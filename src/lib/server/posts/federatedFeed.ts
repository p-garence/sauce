/**
 * @module server/posts/federatedFeed
 * @description Orchestration du flux « Fédération » (`friends_network`) : fusion local + instances amies,
 * filtrage en mémoire des posts distants, déduplication et upgrade des posts matérialisés.
 */

import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	posts,
	hiddenPosts,
	userFeeds,
	userGroups,
	userGroupMembers,
	userBlocks,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import type { FeedSortMode, PostData } from '#lib/types/index.ts';
import type { CursorData } from '../cursor';
import { canSeePost, notHidden, notSeen } from './helpers';
import { getFriendsNetworkPosts } from '#lib/server/federation/index.ts';
import { isEphemeralFederatedPostId } from '#lib/server/federation/helpers.ts';

export type FeedConfigRow = typeof userFeeds.$inferSelect;

/**
 * Filtre un post distant (éphémère ou matérialisé) en mémoire selon les règles
 * d'un flux utilisateur (tags, types de contenu, carrousels, groupes exclus, fenêtre temporelle).
 */
export function matchesRemoteFeedFilters(
	post: PostData,
	feedConfig: FeedConfigRow,
	excludedRemoteUsernames: Set<string>
): boolean {
	// 1. Groupes exclus (membres distants appartenant à un groupe exclu)
	if (
		excludedRemoteUsernames.size > 0 &&
		post.author.username &&
		excludedRemoteUsernames.has(post.author.username.toLowerCase())
	) {
		return false;
	}

	// 2. Fenêtre temporelle (si tri non-chronologique)
	const sortMode = (feedConfig.sortMode as FeedSortMode) || 'chrono';
	const timeWindow = feedConfig.timeWindow || '7d';
	if (sortMode !== 'chrono' && timeWindow !== 'all') {
		const msMap: Record<string, number> = {
			'24h': 24 * 60 * 60 * 1000,
			'7d': 7 * 24 * 60 * 60 * 1000,
			'30d': 30 * 24 * 60 * 60 * 1000
		};
		const windowMs = msMap[timeWindow];
		if (windowMs) {
			const cutoff = Date.now() - windowMs;
			if (new Date(post.createdAt).getTime() < cutoff) {
				return false;
			}
		}
	}

	// 3. Filtre par tags (inclusion ou exclusion)
	const tagMode =
		feedConfig.tagFilterMode ||
		(feedConfig.includeTags && feedConfig.includeTags.length > 0 ? 'include' : 'all');
	if (
		tagMode !== 'all' &&
		feedConfig.includeTags &&
		Array.isArray(feedConfig.includeTags) &&
		feedConfig.includeTags.length > 0
	) {
		const targetTags = new Set(
			(feedConfig.includeTags as string[])
				.map((t) => t.trim().toLowerCase().replace(/^#+/, ''))
				.filter(Boolean)
		);
		if (targetTags.size > 0) {
			const postTagSet = new Set((post.tags || []).map((t) => t.trim().toLowerCase()));
			let hasMatch = false;
			for (const t of targetTags) {
				if (postTagSet.has(t)) {
					hasMatch = true;
					break;
				}
			}
			if (tagMode === 'include' && !hasMatch) return false;
			if (tagMode === 'exclude' && hasMatch) return false;
		}
	}

	// 4. Filtre par type de contenu
	if (
		feedConfig.contentTypes &&
		Array.isArray(feedConfig.contentTypes) &&
		feedConfig.contentTypes.length > 0
	) {
		const types = feedConfig.contentTypes as string[];
		if (feedConfig.contentTypeFilterMode === 'include' && !types.includes(post.postType)) {
			return false;
		}
		if (feedConfig.contentTypeFilterMode === 'exclude' && types.includes(post.postType)) {
			return false;
		}
	}

	// 5. Sous-filtre des carrousels
	if (
		post.postType === 'carousel' &&
		feedConfig.carouselContentTypes &&
		Array.isArray(feedConfig.carouselContentTypes) &&
		feedConfig.carouselContentTypes.length > 0
	) {
		const childTypes = feedConfig.carouselContentTypes as string[];
		const slides = Array.isArray(post.mediaUrls) ? post.mediaUrls : [];
		const hasSlideOfType = slides.some((s) => childTypes.includes(s.type));
		if (feedConfig.carouselContentTypeFilterMode === 'include' && !hasSlideOfType) {
			return false;
		}
		if (feedConfig.carouselContentTypeFilterMode === 'exclude' && hasSlideOfType) {
			return false;
		}
	}

	return true;
}

/**
 * Trie une liste fusionnée de posts locaux et distants selon le mode de tri configuré.
 */
export function sortMergedPosts(list: PostData[], sortMode: FeedSortMode): PostData[] {
	const copy = [...list];
	switch (sortMode) {
		case 'oldest':
			return copy.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
		case 'trending':
			return copy.sort((a, b) => {
				const scoreA = (a.likesCount || 0) + (a.commentsCount || 0) * 2;
				const scoreB = (b.likesCount || 0) + (b.commentsCount || 0) * 2;
				if (scoreB !== scoreA) return scoreB - scoreA;
				return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
			});
		case 'discussed':
			return copy.sort((a, b) => {
				const diff = (b.commentsCount || 0) - (a.commentsCount || 0);
				if (diff !== 0) return diff;
				return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
			});
		case 'random':
			return copy.sort(() => Math.random() - 0.5);
		case 'chrono':
		default:
			return copy.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
	}
}

/**
 * Charge, filtre, déduplique et fusionne un flux « Fédération » (`friends_network`)
 * en combinant le flux local filtré et les publications publiques des instances amies.
 */
export async function getFriendsNetworkFeedPosts(params: {
	userId: string;
	feedConfig: FeedConfigRow;
	effectiveLimit: number;
	cursor?: CursorData | null;
	depth: number;
	forceHideSeen: boolean;
	forceRefresh: boolean;
	fetchLocalPosts: (
		localConfigOverride: FeedConfigRow
	) => Promise<{ posts: PostData[]; nextCursor: CursorData | null }>;
	queryMaterializedPosts: (options: {
		where: SQL | undefined;
		limit: number;
		viewerId: string;
	}) => Promise<PostData[]>;
}): Promise<{ posts: PostData[]; nextCursor: CursorData | null }> {
	const {
		userId,
		feedConfig,
		effectiveLimit,
		cursor,
		forceHideSeen,
		forceRefresh,
		fetchLocalPosts,
		queryMaterializedPosts
	} = params;

	const effectiveSortMode = (feedConfig.sortMode as FeedSortMode) || 'chrono';
	const hasRemoteFilters =
		(feedConfig.tagFilterMode && feedConfig.tagFilterMode !== 'all') ||
		(feedConfig.includeTags && feedConfig.includeTags.length > 0) ||
		(feedConfig.contentTypeFilterMode && feedConfig.contentTypeFilterMode !== 'all') ||
		(feedConfig.carouselContentTypeFilterMode &&
			feedConfig.carouselContentTypeFilterMode !== 'all') ||
		(feedConfig.excludedGroupIds && feedConfig.excludedGroupIds.length > 0);
	const remoteFetchLimit = hasRemoteFilters ? Math.max(effectiveLimit * 3, 30) : effectiveLimit;
	const remoteCursor =
		effectiveSortMode === 'chrono' && cursor?.lastValue ? String(cursor.lastValue) : null;

	const localConfigOverride: FeedConfigRow = {
		...feedConfig,
		source: 'public'
	};

	const [localResult, remoteResult] = await Promise.all([
		fetchLocalPosts(localConfigOverride),
		getFriendsNetworkPosts({
			limit: remoteFetchLimit,
			cursor: remoteCursor,
			forceRefresh
		})
	]);

	const seenRemoteKeys = new Set<string>();
	for (const lp of localResult.posts) {
		if (lp.remoteDomain && lp.remotePostId) {
			seenRemoteKeys.add(`${lp.remoteDomain}:${lp.remotePostId}`);
		}
	}

	const excludedGroupIds = Array.isArray(feedConfig.excludedGroupIds)
		? (feedConfig.excludedGroupIds as string[])
		: [];

	// Exclure les auteurs distants bloqués (bidirectionnel), les membres de groupes exclus et les posts distants masqués
	const [blockedRemoteRows, hiddenRemoteRows, excludedGroupRemoteRows] = await Promise.all([
		db
			.select({ username: userTable.username })
			.from(userBlocks)
			.innerJoin(
				userTable,
				or(
					and(eq(userBlocks.blockerId, userId), eq(userTable.id, userBlocks.blockedId)),
					and(eq(userBlocks.blockedId, userId), eq(userTable.id, userBlocks.blockerId))
				)
			)
			.where(and(eq(userTable.isRemote, true), isNotNull(userTable.username))),
		db
			.select({
				sourceDomain: posts.sourceDomain,
				remotePostId: posts.remotePostId
			})
			.from(hiddenPosts)
			.innerJoin(posts, eq(hiddenPosts.postId, posts.id))
			.where(and(eq(hiddenPosts.userId, userId), isNotNull(posts.sourceDomain))),
		excludedGroupIds.length > 0
			? db
					.select({ username: userTable.username })
					.from(userGroupMembers)
					.innerJoin(userGroups, eq(userGroups.id, userGroupMembers.groupId))
					.innerJoin(userTable, eq(userTable.id, userGroupMembers.userId))
					.where(
						and(
							eq(userGroups.ownerId, userId),
							inArray(userGroupMembers.groupId, excludedGroupIds),
							eq(userTable.isRemote, true),
							isNotNull(userTable.username)
						)
					)
			: Promise.resolve([])
	]);

	const blockedRemoteUsernames = new Set(
		blockedRemoteRows.map((r) => r.username?.toLowerCase()).filter((u): u is string => Boolean(u))
	);
	const excludedRemoteUsernames = new Set(
		excludedGroupRemoteRows
			.map((r) => r.username?.toLowerCase())
			.filter((u): u is string => Boolean(u))
	);
	for (const hr of hiddenRemoteRows) {
		if (hr.sourceDomain && hr.remotePostId) {
			seenRemoteKeys.add(`${hr.sourceDomain}:${hr.remotePostId}`);
		}
	}

	// Filtrer les posts distants selon les blocs, masquages et filtres du flux
	const candidates = remoteResult.posts.filter((rp) => {
		if (rp.author.username && blockedRemoteUsernames.has(rp.author.username.toLowerCase())) {
			return false;
		}
		if (
			rp.remoteDomain &&
			rp.remotePostId &&
			seenRemoteKeys.has(`${rp.remoteDomain}:${rp.remotePostId}`)
		) {
			return false;
		}
		return matchesRemoteFeedFilters(rp, feedConfig, excludedRemoteUsernames);
	});

	const candidateRemoteIds = candidates
		.map((rp) => rp.remotePostId)
		.filter((id): id is string => Boolean(id));

	const upgradedMap = new Map<string, PostData>();
	const excludedMaterializedKeys = new Set<string>();
	if (candidateRemoteIds.length > 0) {
		const materializedConditions: (SQL | undefined)[] = [
			isNotNull(posts.sourceDomain),
			inArray(posts.remotePostId, candidateRemoteIds),
			canSeePost(userId),
			notHidden(userId)
		];
		if (feedConfig.hideSeen || forceHideSeen) {
			materializedConditions.push(notSeen(userId));
		}

		const [existingMaterialized, allMaterializedIds] = await Promise.all([
			queryMaterializedPosts({
				where: and(...materializedConditions),
				limit: candidateRemoteIds.length,
				viewerId: userId
			}),
			feedConfig.hideSeen || forceHideSeen
				? db
						.select({ sourceDomain: posts.sourceDomain, remotePostId: posts.remotePostId })
						.from(posts)
						.where(
							and(isNotNull(posts.sourceDomain), inArray(posts.remotePostId, candidateRemoteIds))
						)
				: Promise.resolve([])
		]);

		for (const mp of existingMaterialized) {
			if (mp.remoteDomain && mp.remotePostId) {
				upgradedMap.set(`${mp.remoteDomain}:${mp.remotePostId}`, mp);
			}
		}
		// Si un post distant matérialisé a été filtré par hideSeen, ne pas le réinjecter en version éphémère
		for (const row of allMaterializedIds) {
			if (row.sourceDomain && row.remotePostId) {
				const key = `${row.sourceDomain}:${row.remotePostId}`;
				if (!upgradedMap.has(key)) {
					excludedMaterializedKeys.add(key);
				}
			}
		}
	}

	const dedupedRemote: PostData[] = [];
	for (const rp of candidates) {
		const key = rp.remoteDomain && rp.remotePostId ? `${rp.remoteDomain}:${rp.remotePostId}` : '';
		if (key && excludedMaterializedKeys.has(key)) continue;
		dedupedRemote.push((key && upgradedMap.get(key)) || rp);
	}

	const merged = sortMergedPosts([...localResult.posts, ...dedupedRemote], effectiveSortMode);

	const pagePosts = merged.slice(0, effectiveLimit);
	const hasMore =
		merged.length > effectiveLimit ||
		Boolean(localResult.nextCursor) ||
		Boolean(remoteResult.nextCursor);

	let nextCursor: CursorData | null = null;
	if (hasMore && pagePosts.length > 0 && effectiveSortMode === 'chrono') {
		const lastPost = pagePosts[pagePosts.length - 1];
		const lastIso =
			lastPost.createdAt instanceof Date
				? lastPost.createdAt.toISOString()
				: new Date(lastPost.createdAt).toISOString();
		nextCursor = {
			type: 'chrono',
			lastValue: lastIso,
			lastId: isEphemeralFederatedPostId(lastPost.id) ? '' : lastPost.id
		};
	}

	return {
		posts: pagePosts,
		nextCursor
	};
}
