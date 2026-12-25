/**
 * @module server/posts/interactions
 * @description Interactions et mutations unitaires sur les publications (likes, masquage, vues, suppression, visibilité).
 */

import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	posts,
	postLikes,
	hiddenPosts,
	postViews,
	user as userTable,
	follows,
	userGroups
} from '#lib/server/db/schema/index.ts';
import { assertCanSeePost, canSeePostSql, notBlockedSql } from '#lib/server/permissions/index.ts';
import {
	sendNotification,
	removeUnreadNotification,
	type NotificationPayload
} from '#lib/server/notifications.ts';
import {
	isEphemeralFederatedPostId,
	resolveLocalOrFederatedPostId,
	sendFederatedLikeEvent,
	deliverPostDeleteToRemoteFollowers,
	deliverPostUpsertToRemoteFollowers,
	isFederatablePostVisibility
} from '#lib/server/federation/index.ts';
import { deleteMediaFiles } from '#lib/server/media/index.ts';
import {
	notifyRecoPostDelete,
	notifyRecoPostUpsert,
	notifyRecoUserInteraction
} from '#lib/server/reco/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { CarouselItem, PostVisibility } from '#lib/types/index.ts';

/**
 * Ajoute ou retire un like sur une publication (locale ou fédérée), met à jour le compteur
 * dans une transaction, déclenche les notifications et propage l'événement fédéré.
 */
export async function togglePostLike(params: {
	userId: string;
	rawPostId: string;
	action: 'like' | 'unlike';
	fallbackOrigin?: string;
}): Promise<
	{ ok: true; materializedPostId?: string } | { ok: false; status: number; error: string }
> {
	const { userId, rawPostId, action, fallbackOrigin } = params;

	const resolved = await resolveLocalOrFederatedPostId(rawPostId, { fallbackOrigin });
	if (!resolved) {
		return { ok: false, status: 404, error: 'Publication distante introuvable' };
	}
	const { postId, materializedPostId } = resolved;

	if (action === 'like') {
		await assertCanSeePost(userId, postId);
	}

	await db.transaction(async (tx) => {
		if (action === 'like') {
			const inserted = await tx
				.insert(postLikes)
				.values({ userId, postId })
				.onConflictDoNothing()
				.returning({ postId: postLikes.postId });

			if (inserted.length > 0) {
				const updatedPosts = await tx
					.update(posts)
					.set({ likesCount: sql`${posts.likesCount} + 1` })
					.where(eq(posts.id, postId))
					.returning({ authorId: posts.authorId });

				if (updatedPosts.length > 0) {
					const notif: NotificationPayload = {
						recipientId: updatedPosts[0].authorId,
						entityId: postId,
						type: 'like',
						actorId: userId
					};
					sendNotification(notif);
				}
			}
		} else {
			const deleted = await tx
				.delete(postLikes)
				.where(and(eq(postLikes.userId, userId), eq(postLikes.postId, postId)))
				.returning({ postId: postLikes.postId });

			if (deleted.length > 0) {
				await tx
					.update(posts)
					.set({ likesCount: sql`GREATEST(0, ${posts.likesCount} - 1)` })
					.where(eq(posts.id, postId));

				await removeUnreadNotification({
					actorId: userId,
					entityId: postId,
					type: 'like'
				});
			}
		}
	});

	void sendFederatedLikeEvent({ userId, postId, action }).catch((err) =>
		console.error('[Federation] Erreur Like/Unlike:', err)
	);
	void notifyRecoPostUpsert(postId).catch(() => {});
	void notifyRecoUserInteraction({
		userId,
		action: action === 'like' ? 'add' : 'remove',
		kind: 'like',
		postId
	}).catch(() => {});

	return {
		ok: true,
		...(materializedPostId ? { materializedPostId } : {})
	};
}

/**
 * Retourne la liste des utilisateurs ayant aimé une publication (hors utilisateurs bloqués).
 */
export async function getPostLikers(params: {
	viewerId: string;
	rawPostId: string;
	fallbackOrigin?: string;
}) {
	let postId = params.rawPostId;

	if (isEphemeralFederatedPostId(postId)) {
		const resolved = await resolveLocalOrFederatedPostId(postId, {
			fallbackOrigin: params.fallbackOrigin
		});
		if (!resolved) {
			return [];
		}
		postId = resolved.postId;
	}

	if (!isValidUuid(postId)) {
		throw error(404, 'Post introuvable');
	}

	await assertCanSeePost(params.viewerId, postId);

	return db
		.select({
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			image: userTable.image,
			likedAt: postLikes.createdAt,
			isFollowing: sql<boolean>`EXISTS (
				SELECT 1 FROM ${follows} f 
				WHERE f.follower_id = ${params.viewerId} 
				AND f.following_id = ${userTable.id} 
				AND f.status = 'accepted'
			)`.as('is_following')
		})
		.from(postLikes)
		.innerJoin(userTable, eq(postLikes.userId, userTable.id))
		.where(and(eq(postLikes.postId, postId), notBlockedSql(params.viewerId, userTable.id)))
		.orderBy(desc(postLikes.createdAt));
}

/**
 * Masque ou démasque une publication (locale ou fédérée) pour un utilisateur.
 */
export async function togglePostHide(params: {
	userId: string;
	rawPostId: string;
	action: 'hide' | 'unhide';
	fallbackOrigin?: string;
}): Promise<
	{ ok: true; materializedPostId?: string } | { ok: false; status: number; error: string }
> {
	const { userId, rawPostId, action, fallbackOrigin } = params;

	const resolved = await resolveLocalOrFederatedPostId(rawPostId, { fallbackOrigin });
	if (!resolved) {
		return { ok: false, status: 404, error: 'Publication distante introuvable' };
	}
	const { postId, materializedPostId } = resolved;

	if (action === 'hide') {
		await assertCanSeePost(userId, postId);
		await db.insert(hiddenPosts).values({ userId, postId }).onConflictDoNothing();
	} else {
		await db
			.delete(hiddenPosts)
			.where(and(eq(hiddenPosts.userId, userId), eq(hiddenPosts.postId, postId)));
	}

	void notifyRecoUserInteraction({
		userId,
		action: action === 'hide' ? 'add' : 'remove',
		kind: 'hide',
		postId
	}).catch(() => {});

	return {
		ok: true,
		...(materializedPostId ? { materializedPostId } : {})
	};
}

/**
 * Enregistre en batch les vues de publications visibles par l'utilisateur (idempotent).
 */
export async function recordPostViews(userId: string, postIds: string[]): Promise<void> {
	const safePostIds = postIds.filter((id) => isValidUuid(id)).slice(0, 100);
	if (safePostIds.length === 0) return;

	const existingPosts = await db
		.select({ id: posts.id })
		.from(posts)
		.where(and(inArray(posts.id, safePostIds), canSeePostSql(userId)));

	if (existingPosts.length === 0) return;

	const values = existingPosts.map((p) => ({
		userId,
		postId: p.id
	}));

	await db.insert(postViews).values(values).onConflictDoNothing();
}

/**
 * Supprime une publication (par son auteur ou un administrateur), purge ses médias locaux
 * et propage la suppression vers les abonnés distants si le post est originaire de l'instance.
 */
export async function deletePostById(params: {
	postId: string;
	actorId: string;
	isAdmin: boolean;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
	const { postId, actorId, isAdmin } = params;

	const targetPost = await db.query.posts.findFirst({
		where: eq(posts.id, postId)
	});

	if (!targetPost) {
		return { ok: false, status: 404, error: 'Post introuvable' };
	}

	const isOwner = targetPost.authorId === actorId;
	if (!isOwner && !isAdmin) {
		return { ok: false, status: 403, error: 'Action non autorisée' };
	}

	await db.delete(posts).where(eq(posts.id, postId));

	if (!targetPost.sourceDomain) {
		await deleteMediaFiles(targetPost.mediaUrls as CarouselItem[] | null);

		void deliverPostDeleteToRemoteFollowers({
			authorId: targetPost.authorId,
			postId: targetPost.id
		}).catch((err) => console.error('[Federation] Erreur PostDelete (suppression):', err));
		void notifyRecoPostDelete([targetPost.id]).catch(() => {});
	}

	return { ok: true };
}

/**
 * Met à jour la visibilité d'une publication locale et synchronise sa diffusion fédérée.
 */
export async function updateSinglePostVisibility(params: {
	postId: string;
	authorId: string;
	visibility: string;
	groupId?: string | null;
}): Promise<
	| { ok: true; visibility: PostVisibility; groupId: string | null }
	| { ok: false; status: number; error: string }
> {
	const { postId, authorId, visibility, groupId } = params;

	const validStandardVisibilities = ['public', 'followers', 'group', 'private', 'network'];
	let isValid = validStandardVisibilities.includes(visibility);

	if (visibility === 'public') {
		const settings = await getInstanceSettings();
		if (!settings.privacySettings.isPublicInstance) {
			return {
				ok: false,
				status: 400,
				error: "La visibilité publique n'est pas autorisée lorsque l'instance est en mode privé."
			};
		}
	}

	if (visibility === 'group') {
		if (!groupId || typeof groupId !== 'string') {
			isValid = false;
		} else {
			const group = await db.query.userGroups.findFirst({
				where: and(eq(userGroups.id, groupId), eq(userGroups.ownerId, authorId))
			});
			isValid = Boolean(group);
		}
	}

	if (!isValid) {
		return { ok: false, status: 400, error: 'Visibilité invalide ou groupe non autorisé' };
	}

	const existingPost = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), eq(posts.authorId, authorId)),
		columns: { id: true, visibility: true, groupId: true, sourceDomain: true }
	});

	if (!existingPost) {
		return { ok: false, status: 404, error: 'Post introuvable ou accès refusé' };
	}
	if (existingPost.sourceDomain) {
		return { ok: false, status: 403, error: 'Impossible de modifier une publication distante.' };
	}

	const nextVisibility = visibility as PostVisibility;
	const nextGroupId = nextVisibility === 'group' ? (groupId ?? null) : null;

	await db
		.update(posts)
		.set({
			visibility: nextVisibility,
			groupId: nextGroupId,
			isFederated: nextVisibility === 'public'
		})
		.where(and(eq(posts.id, postId), eq(posts.authorId, authorId)));

	if (isFederatablePostVisibility(nextVisibility)) {
		void deliverPostUpsertToRemoteFollowers(postId).catch((err) =>
			console.error('[Federation] Erreur PostUpsert (changement visibilité):', err)
		);
	} else if (isFederatablePostVisibility(existingPost.visibility)) {
		void deliverPostDeleteToRemoteFollowers({
			authorId,
			postId
		}).catch((err) =>
			console.error('[Federation] Erreur PostDelete (changement visibilité):', err)
		);
	}
	void notifyRecoPostUpsert(postId).catch(() => {});

	return { ok: true, visibility: nextVisibility, groupId: nextGroupId };
}

/**
 * Charge une publication avec ses packs d'icônes/émojis pour l'écran d'édition.
 */
export async function getPostForEditing(postId: string) {
	return db.query.posts.findFirst({
		where: eq(posts.id, postId),
		with: {
			attachedPack: {
				with: {
					owner: { columns: { id: true, username: true, name: true, image: true } }
				}
			}
		}
	});
}
