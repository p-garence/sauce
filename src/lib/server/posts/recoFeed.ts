/**
 * @module server/posts/recoFeed
 * @description Exécution d'un flux de source `recommended` via un moteur externe `social_reco`
 * avec respect strict des 3 niveaux de consentement (`none`, `partial`, `total`),
 * matérialisation transparente des posts fédérés et repli automatique (circuit-breaker) en cas d'indisponibilité.
 */

import { and, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	hiddenPosts,
	instances,
	postViews,
	posts,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import type { PostData } from '#lib/types/index.ts';
import type { CursorData } from '../cursor';
import { isValidUuid } from '#lib/utils/validation.ts';
import {
	getLocalInstanceDomain,
	materializeRemotePublicPost
} from '#lib/server/federation/index.ts';
import { sanitizeRecoParams } from '#lib/server/flux.ts';
import {
	computeAnonActorKey,
	getActiveRecoServerTargets,
	getAuthorAffinityScores,
	getEphemeralPublicSeeds,
	postRecoRecommend
} from '#lib/server/reco/index.ts';
import { canSeePost, notHidden, notSeen } from './helpers';
import { buildSortStrategy } from './sorting';
import type { FeedConfigRow } from './federatedFeed';

type QueryPostsFn = (options: {
	where: SQL | undefined;
	limit: number;
	viewerId: string;
	orderBy?: SQL[];
}) => Promise<PostData[]>;

function formatPostKey(
	row: { id: string; sourceDomain: string | null; remotePostId: string | null },
	localDomain: string
): string {
	if (row.sourceDomain && row.remotePostId) {
		return `${row.sourceDomain.toLowerCase()}/${row.remotePostId}`;
	}
	return `${localDomain}/${row.id}`;
}

/**
 * Repli local instantané (circuit-breaker) lorsque le serveur `social_reco` est désactivé ou injoignable :
 * retourne les publications publiques locales triées par score de tendance, bonifiées par l'affinité
 * locale de l'utilisateur sur la première page lorsque son consentement est `partial` ou `total`.
 */
async function getLocalFallbackRecommendedPosts(params: {
	userId: string;
	effectiveLimit: number;
	cursor?: CursorData | null;
	hideSeen: boolean;
	consentLevel: 'none' | 'partial' | 'total';
	queryPostsFn: QueryPostsFn;
}): Promise<{ posts: PostData[]; nextCursor: CursorData | null }> {
	const { userId, effectiveLimit, cursor, hideSeen, consentLevel, queryPostsFn } = params;
	const fallbackOffset =
		cursor?.type === 'reco_session' && cursor.lastId === 'local_fallback'
			? Math.max(0, Math.floor(Number(cursor.lastValue) || 0))
			: 0;

	const conditions: SQL[] = [isNull(posts.sourceDomain), canSeePost(userId), notHidden(userId)];
	if (hideSeen) {
		conditions.push(notSeen(userId));
	}

	const { conditions: sortConditions, orderByClause } = buildSortStrategy('trending', null, '30d');
	conditions.push(...sortConditions);

	const poolLimit = Math.min(120, Math.max(fallbackOffset + effectiveLimit + 15, 45));
	const candidates = await queryPostsFn({
		where: and(...conditions),
		limit: poolLimit,
		viewerId: userId,
		orderBy: orderByClause
	});

	let ranked = candidates;
	if (consentLevel !== 'none' && candidates.length > 1) {
		const affinityMap = await getAuthorAffinityScores(userId);
		const nowMs = Date.now();
		ranked = [...candidates].sort((a, b) => {
			const ageA = Math.max(0, (nowMs - new Date(a.createdAt).getTime()) / 3_600_000);
			const ageB = Math.max(0, (nowMs - new Date(b.createdAt).getTime()) / 3_600_000);
			const baseA = (a.likesCount + (a.commentsCount || 0) * 2 + 1) / Math.pow(ageA + 2, 1.2);
			const baseB = (b.likesCount + (b.commentsCount || 0) * 2 + 1) / Math.pow(ageB + 2, 1.2);
			const boostA = Math.min(6, affinityMap.get(a.author.id) ?? 0) * 0.5;
			const boostB = Math.min(6, affinityMap.get(b.author.id) ?? 0) * 0.5;
			const diff = baseB + boostB - (baseA + boostA);
			if (Math.abs(diff) > 1e-6) return diff;
			return b.id.localeCompare(a.id);
		});
	}

	const pagePosts = ranked.slice(fallbackOffset, fallbackOffset + effectiveLimit);
	const nextOffset = fallbackOffset + pagePosts.length;
	const nextCursor: CursorData | null =
		nextOffset < ranked.length
			? {
					type: 'reco_session',
					lastId: 'local_fallback',
					lastValue: nextOffset
				}
			: null;

	return { posts: pagePosts, nextCursor };
}

/**
 * Interroge le moteur `social_reco` associé au flux `recommended` et reconstruit la liste ordonnée de `PostData`.
 */
export async function getRecommendedFeedPosts(params: {
	userId: string;
	feedConfig: FeedConfigRow;
	effectiveLimit: number;
	cursor?: CursorData | null;
	forceHideSeen: boolean;
	queryPostsFn: QueryPostsFn;
}): Promise<{ posts: PostData[]; nextCursor: CursorData | null }> {
	const { userId, feedConfig, effectiveLimit, cursor, forceHideSeen, queryPostsFn } = params;
	const hideSeen = Boolean(feedConfig.hideSeen || forceHideSeen);

	const [viewer] = await db
		.select({ consentLevel: userTable.consentLevel })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.limit(1);
	const consentLevel = viewer?.consentLevel ?? 'none';

	const activeServers = await getActiveRecoServerTargets();
	const targetServer =
		(feedConfig.recoServerId
			? activeServers.find((s) => s.id === feedConfig.recoServerId)
			: null) ??
		activeServers[0] ??
		null;

	if (!targetServer) {
		return getLocalFallbackRecommendedPosts({
			userId,
			effectiveLimit,
			cursor,
			hideSeen,
			consentLevel,
			queryPostsFn
		});
	}

	const algoId =
		feedConfig.recoAlgoId?.trim() ||
		targetServer.enabledAlgoIds[0] ||
		targetServer.cachedAlgorithms[0]?.id ||
		'for-you-clusters-v1';

	const localDomain = getLocalInstanceDomain().toLowerCase();

	try {
		const [bannedRows, hiddenRows, seenRows, ephemeralSeeds] = await Promise.all([
			db
				.select({ domain: instances.domain })
				.from(instances)
				.where(eq(instances.trustLevel, 'banned')),
			db
				.select({
					id: posts.id,
					sourceDomain: posts.sourceDomain,
					remotePostId: posts.remotePostId
				})
				.from(hiddenPosts)
				.innerJoin(posts, eq(hiddenPosts.postId, posts.id))
				.where(eq(hiddenPosts.userId, userId))
				.orderBy(desc(hiddenPosts.createdAt))
				.limit(80),
			hideSeen
				? db
						.select({
							id: posts.id,
							sourceDomain: posts.sourceDomain,
							remotePostId: posts.remotePostId
						})
						.from(postViews)
						.innerJoin(posts, eq(postViews.postId, posts.id))
						.where(eq(postViews.userId, userId))
						.orderBy(desc(postViews.viewedAt))
						.limit(120)
				: Promise.resolve([]),
			consentLevel === 'partial' ? getEphemeralPublicSeeds(userId) : Promise.resolve(null)
		]);

		const excludeKeySet = new Set<string>();
		for (const h of hiddenRows) excludeKeySet.add(formatPostKey(h, localDomain));
		for (const s of seenRows) excludeKeySet.add(formatPostKey(s, localDomain));

		const excludedDomains = bannedRows.map((b) => b.domain.toLowerCase());
		const anonActorKey =
			consentLevel === 'total' ? computeAnonActorKey(targetServer.hmacSalt, userId) : null;

		const isRecoSessionCursor = cursor?.type === 'reco_session' && Boolean(cursor.lastId);
		const sessionId = isRecoSessionCursor ? cursor!.lastId : null;
		const offset = isRecoSessionCursor ? Math.max(0, Number(cursor!.lastValue) || 0) : 0;

		const recoRes = await postRecoRecommend(targetServer, {
			algoId,
			params: sanitizeRecoParams(feedConfig.recoParams),
			limit: effectiveLimit,
			sessionId,
			offset,
			anonActorKey,
			ephemeralSeeds,
			excludePostKeys: Array.from(excludeKeySet).slice(0, 200),
			excludedDomains
		});

		if (!recoRes.items || recoRes.items.length === 0) {
			return { posts: [], nextCursor: null };
		}

		// Résolution des identifiants locaux et matérialisation transparente des éventuels posts distants
		const resolvedIds = await Promise.all(
			recoRes.items.map(async (item) => {
				const domain = item.originDomain.trim().toLowerCase();
				const postId = item.postId.trim();
				if (!domain || !isValidUuid(postId)) return null;

				if (domain === localDomain) {
					return postId;
				}
				return materializeRemotePublicPost({
					domain,
					remotePostId: postId
				}).catch(() => null);
			})
		);

		const orderedIds: string[] = [];
		const seenUuidSet = new Set<string>();
		for (const id of resolvedIds) {
			if (id && !seenUuidSet.has(id)) {
				seenUuidSet.add(id);
				orderedIds.push(id);
			}
		}

		if (orderedIds.length === 0) {
			const nextCursor: CursorData | null = recoRes.nextSession
				? {
						type: 'reco_session',
						lastId: recoRes.nextSession.sessionId,
						lastValue: recoRes.nextSession.nextOffset
					}
				: null;
			return { posts: [], nextCursor };
		}

		const visibilityConditions: SQL[] = [
			inArray(posts.id, orderedIds),
			canSeePost(userId),
			notHidden(userId)
		];
		if (hideSeen) {
			visibilityConditions.push(notSeen(userId));
		}

		const loadedPosts = await queryPostsFn({
			where: and(...visibilityConditions),
			limit: orderedIds.length,
			viewerId: userId
		});

		const byId = new Map<string, PostData>(loadedPosts.map((p) => [p.id, p]));
		const orderedPosts = orderedIds
			.map((id) => byId.get(id))
			.filter((p): p is PostData => Boolean(p));

		const nextCursor: CursorData | null = recoRes.nextSession
			? {
					type: 'reco_session',
					lastId: recoRes.nextSession.sessionId,
					lastValue: recoRes.nextSession.nextOffset
				}
			: null;

		return {
			posts: orderedPosts,
			nextCursor
		};
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		console.warn(`[RecoFeed] Repli sur le tri local (${reason})`);
		return getLocalFallbackRecommendedPosts({
			userId,
			effectiveLimit,
			cursor,
			hideSeen,
			consentLevel,
			queryPostsFn
		});
	}
}
