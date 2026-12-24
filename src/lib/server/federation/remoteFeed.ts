/**
 * @module server/federation/remoteFeed
 * @description Exposition du flux public fédéré et consommation multi-instances avec stratégie de cache configurable (`memory` ou `db`).
 */

import { and, desc, eq, gt, inArray, lt, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assetPacks,
	federatedFeedCache,
	instances,
	posts,
	postTags,
	tags,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';
import { getCached, invalidateCachePrefix, setCached } from '#lib/server/cache.ts';
import { isPublicProfileSql } from '#lib/server/permissions/index.ts';
import type { CarouselItem, PostData, PostType } from '#lib/types/index.ts';
import { assertLocalFederationEnabled, getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import {
	buildFederationMediaProxyUrl,
	buildInstanceBaseUrl,
	normalizeInstanceDomain,
	sendSignedFederationGet
} from './network';
import type { FederatedFeedResponse, FederatedPostItem, FederatedPostMediaItem } from './types';

const MEMORY_FEED_PREFIX = 'fed_remote_feed:';

/**
 * Expose les posts publics locaux (auteurs locaux avec `isPublicProfile = true`) pour les instances amies.
 */
export async function getLocalPublicFederationFeed(options?: {
	limit?: number;
	cursor?: string | null;
	authorUsername?: string | null;
	fallbackOrigin?: string;
}): Promise<FederatedFeedResponse> {
	await assertLocalFederationEnabled();
	const domain = getLocalInstanceDomain(options?.fallbackOrigin);
	const baseUrl = buildInstanceBaseUrl(domain);
	const limit = Math.min(40, Math.max(1, options?.limit ?? 20));

	const conditions = [
		eq(posts.visibility, 'public'),
		eq(userTable.isRemote, false),
		eq(userTable.isBanned, false),
		isPublicProfileSql(userTable.id)
	];

	if (options?.authorUsername) {
		conditions.push(eq(userTable.username, options.authorUsername.trim().toLowerCase()));
	}

	if (options?.cursor) {
		const cursorDate = new Date(options.cursor);
		if (Number.isFinite(cursorDate.getTime())) {
			conditions.push(lt(posts.createdAt, cursorDate));
		}
	}

	const rows = await db
		.select({
			post: posts,
			author: {
				id: userTable.id,
				username: userTable.username,
				name: userTable.name,
				image: userTable.image
			}
		})
		.from(posts)
		.innerJoin(userTable, eq(posts.authorId, userTable.id))
		.where(and(...conditions))
		.orderBy(desc(posts.createdAt))
		.limit(limit + 1);

	const hasMore = rows.length > limit;
	const pageRows = hasMore ? rows.slice(0, limit) : rows;
	const postIds = pageRows.map((r) => r.post.id);

	const tagsMap = new Map<string, string[]>();
	if (postIds.length > 0) {
		const tagRows = await db
			.select({ postId: postTags.postId, name: tags.name })
			.from(postTags)
			.innerJoin(tags, eq(postTags.tagId, tags.id))
			.where(inArray(postTags.postId, postIds));

		for (const tr of tagRows) {
			const list = tagsMap.get(tr.postId) ?? [];
			list.push(tr.name);
			tagsMap.set(tr.postId, list);
		}
	}

	const attachedPackIds = pageRows
		.map((r) => r.post.attachedPackId)
		.filter((id): id is string => Boolean(id));
	const packsMap = new Map<string, typeof assetPacks.$inferSelect>();
	if (attachedPackIds.length > 0) {
		const packRows = await db
			.select()
			.from(assetPacks)
			.where(and(inArray(assetPacks.id, attachedPackIds), eq(assetPacks.isDeletedByOwner, false)))
			.catch(() => []);
		for (const p of packRows) {
			packsMap.set(p.id, p);
		}
	}

	const items: FederatedPostItem[] = pageRows.map(({ post, author }) => {
		const pack = post.attachedPackId ? packsMap.get(post.attachedPackId) : null;
		return {
			id: post.id,
			sourceDomain: domain,
			author: {
				remoteActorId: `${baseUrl}/actors/${author.id}`,
				username: author.username || 'inconnu',
				name: author.name,
				avatarPath: author.image || null
			},
			content: post.content,
			postType: post.postType,
			mediaUrls: Array.isArray(post.mediaUrls)
				? (post.mediaUrls as FederatedPostMediaItem[]).map((m) => ({
						type: m.type,
						content: m.content,
						poster: m.poster,
						align: m.align
					}))
				: null,
			attachedPack: pack
				? {
						remotePackId: pack.remotePackId ?? pack.id,
						sourceDomain: pack.sourceDomain ?? domain,
						kind: pack.kind,
						name: pack.name,
						description: pack.description ?? null,
						payload: pack.payload
					}
				: null,
			tags: tagsMap.get(post.id) ?? [],
			likesCount: post.likesCount,
			commentsCount: post.commentsCount,
			createdAt: post.createdAt.toISOString(),
			remoteUrl: `${baseUrl}/post/${post.id}`
		};
	});

	const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].createdAt : null;

	return { domain, posts: items, nextCursor };
}

/**
 * Récupère les posts publics d'une instance amie donnée en appliquant la stratégie de cache active (`memory` ou `db`).
 */
export async function fetchRemoteInstanceFeed(params: {
	domain: string;
	limit: number;
	authorUsername?: string | null;
	forceRefresh?: boolean;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<FederatedPostItem[]> {
	const domain = normalizeInstanceDomain(params.domain);
	const config = await getFederationCacheConfig();
	const ttlSeconds = config.feedCacheTtlSeconds;
	const authorSuffix = params.authorUsername ? `:author=${params.authorUsername}` : '';
	const cacheKey = `${MEMORY_FEED_PREFIX}${domain}${authorSuffix}`;

	// 1. Lecture cache selon la stratégie configurée (sauf forceRefresh)
	if (!params.forceRefresh) {
		if (config.feedCacheStrategy === 'memory') {
			const cached = getCached<FederatedPostItem[]>(cacheKey);
			if (cached) return cached;
		} else if (!params.authorUsername) {
			const now = new Date();
			const cachedRows = await db
				.select({ payload: federatedFeedCache.payload })
				.from(federatedFeedCache)
				.where(
					and(eq(federatedFeedCache.sourceDomain, domain), gt(federatedFeedCache.expiresAt, now))
				)
				.orderBy(desc(federatedFeedCache.publishedAt))
				.limit(params.limit);

			if (cachedRows.length > 0) {
				return cachedRows.map((r) => r.payload as unknown as FederatedPostItem);
			}
		}
	}

	// 2. Pull signé depuis l'instance amie
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	const identity = await getOrCreateInstanceIdentity();
	const query = new URLSearchParams({ limit: String(Math.min(40, Math.max(1, params.limit))) });
	if (params.authorUsername) {
		query.set('author', params.authorUsername);
	}

	const res = await sendSignedFederationGet<FederatedFeedResponse>({
		targetDomain: domain,
		pathWithQuery: `/api/federation/feed?${query.toString()}`,
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: config.remoteFetchTimeoutMs,
		fetchImpl: params.fetchImpl
	});

	if (!res.ok || !res.body || !Array.isArray(res.body.posts)) {
		return [];
	}

	// Toujours forcer sourceDomain au domaine réellement interrogé
	const normalizedPosts: FederatedPostItem[] = res.body.posts.map((p) => ({
		...p,
		sourceDomain: domain
	}));

	// 3. Écriture cache selon la stratégie configurée
	if (config.feedCacheStrategy === 'memory') {
		setCached(cacheKey, normalizedPosts, ttlSeconds);
	} else if (!params.authorUsername) {
		const now = new Date();
		const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

		// Remplacement propre du snapshot du domaine (retire aussi les posts supprimés/passés privés)
		await db.delete(federatedFeedCache).where(eq(federatedFeedCache.sourceDomain, domain));

		for (const item of normalizedPosts) {
			const publishedAt = new Date(item.createdAt);
			if (!Number.isFinite(publishedAt.getTime())) continue;

			await db
				.insert(federatedFeedCache)
				.values({
					sourceDomain: domain,
					remotePostId: item.id,
					authorUsername: `${item.author.username}@${domain}`,
					payload: item as unknown as Record<string, unknown>,
					publishedAt,
					fetchedAt: now,
					expiresAt
				})
				.onConflictDoUpdate({
					target: [federatedFeedCache.sourceDomain, federatedFeedCache.remotePostId],
					set: {
						payload: item as unknown as Record<string, unknown>,
						publishedAt,
						fetchedAt: now,
						expiresAt
					}
				});
		}
	}

	return normalizedPosts;
}

/**
 * Convertit un `FederatedPostItem` distant en `PostData` affichable dans l'UI (médias réécrits vers le proxy local).
 */
export function mapFederatedPostToPostData(item: FederatedPostItem): PostData {
	const domain = item.sourceDomain;
	const mediaUrls: CarouselItem[] | null = Array.isArray(item.mediaUrls)
		? item.mediaUrls.map((m) => ({
				type: m.type,
				content:
					m.type === 'text'
						? m.content
						: (buildFederationMediaProxyUrl(domain, m.content) ?? m.content),
				poster: m.poster
					? (buildFederationMediaProxyUrl(domain, m.poster) ?? undefined)
					: undefined,
				align: m.align
			}))
		: null;

	let attachedPack = null;
	if (item.attachedPack && isAssetPackKind(item.attachedPack.kind)) {
		const cfg = getAssetPackConfig(item.attachedPack.kind);
		const validated = cfg.validatePayload(item.attachedPack.payload);
		const proxiedPayload = cfg.rewriteMediaUrls(
			validated as never,
			(u) => buildFederationMediaProxyUrl(domain, u) ?? u
		);
		attachedPack = {
			id: item.attachedPack.remotePackId,
			kind: item.attachedPack.kind,
			ownerId: item.author.remoteActorId,
			owner: {
				id: item.author.remoteActorId,
				username: `${item.author.username}@${domain}`,
				name: item.author.name,
				image: buildFederationMediaProxyUrl(domain, item.author.avatarPath)
			},
			name: item.attachedPack.name,
			description: item.attachedPack.description ?? null,
			payload: proxiedPayload,
			isPublished: true,
			isDeletedByOwner: false,
			isInstanceDefault: false,
			likesCount: 0,
			sourceDomain: domain,
			remotePackId: item.attachedPack.remotePackId,
			createdAt: item.createdAt,
			updatedAt: item.createdAt,
			isSaved: false,
			isActive: false,
			isLiked: false
		};
	}

	return {
		id: `fed:${domain}:${item.id}`,
		author: {
			id: item.author.remoteActorId,
			name: item.author.name,
			username: `${item.author.username}@${domain}`,
			avatar: buildFederationMediaProxyUrl(domain, item.author.avatarPath),
			isFollowing: false
		},
		groupId: null,
		content: item.content,
		postType: (item.postType as PostType) || 'text',
		mediaUrls,
		attachedPackId: attachedPack?.id ?? null,
		attachedPack,
		likesCount: item.likesCount ?? 0,
		commentsCount: item.commentsCount ?? 0,
		createdAt: new Date(item.createdAt),
		isLiked: false,
		isHidden: false,
		visibility: 'public',
		tags: item.tags ?? [],
		isRemote: true,
		remoteDomain: domain,
		remotePostId: item.id,
		remoteUrl: item.remoteUrl
	};
}

/**
 * Récupère et fusionne chronologiquement les posts publics de toutes les instances amies (`friends_network`).
 * Tolère les pannes individuelles grâce à `Promise.allSettled` + timeout configurable.
 */
export async function getFriendsNetworkPosts(options?: {
	limit?: number;
	cursor?: string | null;
	forceRefresh?: boolean;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<{ posts: PostData[]; nextCursor: string | null }> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) {
		return { posts: [], nextCursor: null };
	}

	const limit = Math.min(40, Math.max(1, options?.limit ?? 15));
	const friends = await db
		.select({ domain: instances.domain })
		.from(instances)
		.where(and(eq(instances.friendshipStatus, 'accepted'), ne(instances.trustLevel, 'banned')));

	if (friends.length === 0) {
		return { posts: [], nextCursor: null };
	}

	const settled = await Promise.allSettled(
		friends.map((f) =>
			fetchRemoteInstanceFeed({
				domain: f.domain,
				limit: Math.max(limit, 20),
				forceRefresh: options?.forceRefresh,
				fallbackOrigin: options?.fallbackOrigin,
				fetchImpl: options?.fetchImpl
			})
		)
	);

	const merged: FederatedPostItem[] = [];
	for (const outcome of settled) {
		if (outcome.status === 'fulfilled') {
			merged.push(...outcome.value);
		}
	}

	const cursorMs = options?.cursor ? Date.parse(options.cursor) : null;
	const filtered = merged
		.filter((p) => {
			const ts = Date.parse(p.createdAt);
			if (!Number.isFinite(ts)) return false;
			if (cursorMs !== null && Number.isFinite(cursorMs)) {
				return ts < cursorMs;
			}
			return true;
		})
		.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

	const hasMore = filtered.length > limit;
	const page = hasMore ? filtered.slice(0, limit) : filtered;
	const nextCursor = hasMore && page.length > 0 ? page[page.length - 1].createdAt : null;

	return {
		posts: page.map(mapFederatedPostToPostData),
		nextCursor
	};
}

/**
 * Vide le cache des flux distants (RAM + PostgreSQL `federated_feed_cache`), globalement ou pour un domaine.
 */
export async function purgeRemoteFeedCache(rawDomain?: string): Promise<void> {
	if (rawDomain) {
		const domain = normalizeInstanceDomain(rawDomain);
		invalidateCachePrefix(`${MEMORY_FEED_PREFIX}${domain}`);
		await db.delete(federatedFeedCache).where(eq(federatedFeedCache.sourceDomain, domain));
		return;
	}

	invalidateCachePrefix(MEMORY_FEED_PREFIX);
	await db.delete(federatedFeedCache);
}
