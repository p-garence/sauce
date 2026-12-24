/**
 * @module server/posts/profile
 * @description Requêtes paginées des publications d'un profil et des publications aimées.
 */

import { and, sql, eq, lt, lte, gt, gte, or, desc, asc, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { posts, postLikes, hiddenPosts, user, instances } from '#lib/server/db/schema/index.ts';
import type { PostData, PostSortMode } from '#lib/types/index.ts';
import type { CursorData } from '../cursor';
import { getTagsForPosts } from '#lib/server/tags.ts';
import {
	fetchRemoteInstanceFeed,
	mapFederatedPostToPostData
} from '#lib/server/federation/index.ts';
import { isEphemeralFederatedPostId } from '#lib/server/federation/helpers.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import { canSeePost, notHidden, formatPosts } from './helpers';
import { queryPosts } from './feed';
import type { DbPostRow } from './types';

/**
 * Récupère les publications d'un utilisateur cible pour son profil public ou privé,
 * en respectant les permissions de visibilité du viewer et le mode de tri choisi
 * (chronologique descendant, ascendant ou popularité).
 *
 * @param currentUserId - ID de l'utilisateur qui consulte le profil
 * @param targetUserId - ID de l'utilisateur dont on affiche les publications
 * @param limitCount - Nombre de posts par page
 * @param cursor - Curseur de pagination
 * @param sortMode - Mode de tri ('chrono' | 'popular' | 'oldest')
 */
export async function getProfilePosts(
	currentUserId: string | null,
	targetUserId: string,
	limitCount: number,
	cursor?: CursorData | null,
	sortMode: PostSortMode = 'chrono',
	options?: { fallbackOrigin?: string; startFromPostId?: string | null }
): Promise<{ posts: PostData[]; nextCursor: CursorData | null }> {
	const isTargetSystem = targetUserId === 'server-system-user';
	const authorCondition = isTargetSystem
		? eq(posts.isSystem, true)
		: and(eq(posts.authorId, targetUserId), eq(posts.isSystem, false));
	const conditions: (SQL | undefined)[] = [authorCondition, canSeePost(currentUserId)];

	const startFromPostId = !cursor ? options?.startFromPostId?.trim() || null : null;
	if (startFromPostId && isValidUuid(startFromPostId)) {
		const [anchor] = await db
			.select({ id: posts.id, createdAt: posts.createdAt, likesCount: posts.likesCount })
			.from(posts)
			.where(and(eq(posts.id, startFromPostId), authorCondition, canSeePost(currentUserId)))
			.limit(1);

		if (anchor) {
			if (sortMode === 'popular') {
				conditions.push(
					or(
						lt(posts.likesCount, anchor.likesCount),
						and(eq(posts.likesCount, anchor.likesCount), lte(posts.id, anchor.id))
					)
				);
			} else if (sortMode === 'oldest') {
				conditions.push(
					or(
						gt(posts.createdAt, anchor.createdAt),
						and(eq(posts.createdAt, anchor.createdAt), gte(posts.id, anchor.id))
					)
				);
			} else {
				conditions.push(
					or(
						lt(posts.createdAt, anchor.createdAt),
						and(eq(posts.createdAt, anchor.createdAt), lte(posts.id, anchor.id))
					)
				);
			}
		}
	}

	if (cursor && cursor.lastValue !== undefined) {
		if (sortMode === 'popular') {
			const lastLikes = Number(cursor.lastValue);
			if (!Number.isNaN(lastLikes)) {
				conditions.push(
					or(
						lt(posts.likesCount, lastLikes),
						and(eq(posts.likesCount, lastLikes), lt(posts.id, cursor.lastId))
					)
				);
			}
		} else if (sortMode === 'oldest') {
			const cursorDate = new Date(cursor.lastValue as string);
			if (!Number.isNaN(cursorDate.getTime())) {
				conditions.push(gt(posts.createdAt, cursorDate));
			}
		} else {
			const cursorDate = new Date(cursor.lastValue as string);
			if (!Number.isNaN(cursorDate.getTime())) {
				conditions.push(lt(posts.createdAt, cursorDate));
			}
		}
	}

	let orderByClause = [desc(posts.createdAt), desc(posts.id)];
	if (sortMode === 'oldest') {
		orderByClause = [asc(posts.createdAt), asc(posts.id)];
	} else if (sortMode === 'popular') {
		orderByClause = [desc(posts.likesCount), desc(posts.id)];
	}

	let fetchedPosts = await queryPosts({
		where: and(...conditions),
		limit: limitCount,
		viewerId: currentUserId || '',
		orderBy: orderByClause
	});

	// Pour un profil distant sur la 1re page : fusionner les posts matérialisés (PostUpsert, followers, etc.)
	// avec le flux public de l'instance si celle-ci est une instance amie, sans aucun doublon.
	if (!cursor && !isTargetSystem) {
		const targetUser = await db.query.user.findFirst({
			where: eq(user.id, targetUserId),
			columns: { isRemote: true, homeDomain: true, username: true, profileVisibility: true }
		});

		if (
			targetUser?.isRemote &&
			targetUser.homeDomain &&
			targetUser.username &&
			targetUser.profileVisibility?.isPublicProfile !== false
		) {
			const [inst] = await db
				.select({ friendshipStatus: instances.friendshipStatus, trustLevel: instances.trustLevel })
				.from(instances)
				.where(eq(instances.domain, targetUser.homeDomain))
				.limit(1);

			// Toute instance non bannie peut exposer les publications publiques d'un profil public précis (?author=...)
			if (!inst || inst.trustLevel !== 'banned') {
				const localAuthorUsername = targetUser.username.split('@')[0];
				const remoteItems = await fetchRemoteInstanceFeed({
					domain: targetUser.homeDomain,
					limit: Math.max(limitCount, 20),
					authorUsername: localAuthorUsername,
					fallbackOrigin: options?.fallbackOrigin
				}).catch(() => []);

				if (remoteItems.length > 0) {
					const existingRemoteIds = await db
						.select({ remotePostId: posts.remotePostId })
						.from(posts)
						.where(eq(posts.authorId, targetUserId));
					const materializedIdSet = new Set(
						existingRemoteIds.map((r) => r.remotePostId).filter((id): id is string => Boolean(id))
					);

					const extraEphemeral = remoteItems
						.filter((item) => !materializedIdSet.has(item.id))
						.map(mapFederatedPostToPostData);

					if (extraEphemeral.length > 0) {
						const combined = [...fetchedPosts, ...extraEphemeral];
						if (sortMode === 'popular') {
							combined.sort((a, b) => b.likesCount - a.likesCount);
						} else if (sortMode === 'oldest') {
							combined.sort(
								(a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
							);
						} else {
							combined.sort(
								(a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
							);
						}
						if (startFromPostId) {
							const anchorIdx = combined.findIndex((p) => p.id === startFromPostId);
							fetchedPosts =
								anchorIdx >= 0
									? combined.slice(anchorIdx, anchorIdx + limitCount)
									: combined.slice(0, limitCount);
						} else {
							fetchedPosts = combined.slice(0, limitCount);
						}
					}
				}
			}
		}
	}

	let nextCursor: CursorData | null = null;
	if (fetchedPosts.length === limitCount) {
		const lastPost = fetchedPosts[fetchedPosts.length - 1];
		if (!isEphemeralFederatedPostId(lastPost.id)) {
			let lastValue: string | number = lastPost.createdAt.toISOString();
			if (sortMode === 'popular') {
				lastValue = lastPost.likesCount;
			}

			nextCursor = {
				type: `profile_${sortMode}` as CursorData['type'],
				lastValue,
				lastId: lastPost.id
			};
		}
	}
	return { posts: fetchedPosts, nextCursor };
}

/**
 * Récupère les publications aimées (likées) par un utilisateur cible,
 * ordonnées par date décroissante du like, en filtrant les posts que le viewer a le droit de voir.
 *
 * @param viewerId - ID de l'utilisateur effectuant la consultation
 * @param targetUserId - ID de l'utilisateur dont on consulte les likes
 * @param limitCount - Nombre de posts par page
 * @param cursor - Curseur basé sur le timestamp du like
 */
export async function getLikedPosts(
	viewerId: string,
	targetUserId: string,
	limitCount: number,
	cursor?: CursorData | null,
	options?: { startFromPostId?: string | null }
): Promise<{ posts: PostData[]; nextCursor: CursorData | null }> {
	const conditions: (SQL | undefined)[] = [
		eq(postLikes.userId, targetUserId),
		canSeePost(viewerId),
		notHidden(viewerId)
	];

	const startFromPostId = !cursor ? options?.startFromPostId?.trim() || null : null;
	if (startFromPostId && isValidUuid(startFromPostId)) {
		const [anchorLike] = await db
			.select({ createdAt: postLikes.createdAt })
			.from(postLikes)
			.where(and(eq(postLikes.userId, targetUserId), eq(postLikes.postId, startFromPostId)))
			.limit(1);

		if (anchorLike) {
			conditions.push(lte(postLikes.createdAt, anchorLike.createdAt));
		}
	}

	if (cursor && cursor.type === 'likes') {
		const cursorDate = new Date(cursor.lastValue as string);
		if (!Number.isNaN(cursorDate.getTime())) {
			conditions.push(lt(postLikes.createdAt, cursorDate));
		}
	}

	// INNER JOIN pour trier par date de Like
	const rows = await db
		.select({
			post: posts,
			author: { id: user.id, username: user.username, name: user.name, image: user.image },
			likedAt: postLikes.createdAt,
			isLiked:
				sql<boolean>`EXISTS (SELECT 1 FROM ${postLikes} pl WHERE pl.post_id = ${posts.id} AND pl.user_id = ${viewerId})`.as(
					'is_liked'
				),
			isHidden:
				sql<boolean>`EXISTS (SELECT 1 FROM ${hiddenPosts} hp WHERE hp.post_id = ${posts.id} AND hp.user_id = ${viewerId})`.as(
					'is_hidden'
				)
		})
		.from(postLikes)
		.innerJoin(posts, eq(postLikes.postId, posts.id))
		.innerJoin(user, eq(posts.authorId, user.id))
		.where(and(...conditions))
		.orderBy(desc(postLikes.createdAt))
		.limit(limitCount);

	const flatRows = rows.map((row) => ({
		...row.post,
		author: row.author,
		likedAt: row.likedAt,
		isLiked: row.isLiked,
		isHidden: row.isHidden
	}));

	const postIds = flatRows.map((r) => r.id);
	const tagsMap = await getTagsForPosts(postIds);
	const formattedPosts = formatPosts(flatRows as DbPostRow[], tagsMap);

	let nextCursor: CursorData | null = null;
	if (formattedPosts.length === limitCount) {
		const lastPost = formattedPosts[formattedPosts.length - 1];
		if (lastPost.likedAt) {
			nextCursor = {
				type: 'likes',
				lastValue: lastPost.likedAt.toISOString(),
				lastId: lastPost.id
			};
		}
	}

	return { posts: formattedPosts, nextCursor };
}
