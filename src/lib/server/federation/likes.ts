/**
 * @module server/federation/likes
 * @description Likes et unlikes inter-instances (`LikePost`, `UnlikePost`).
 */

import { db } from '#lib/server/db/index.ts';
import { postLikes, posts, user as userTable } from '#lib/server/db/schema/index.ts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { sendNotification, removeUnreadNotification } from '#lib/server/notifications.ts';
import { assertCanSeePost, isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { enqueueFederationEvent } from './outbox';

/**
 * Envoie un événement `LikePost` ou `UnlikePost` vers l'instance d'origine d'un post fédéré.
 */
export async function sendFederatedLikeEvent(params: {
	userId: string;
	postId: string;
	action: 'like' | 'unlike';
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [post, actor] = await Promise.all([
		db.query.posts.findFirst({
			where: eq(posts.id, params.postId),
			columns: { id: true, sourceDomain: true, remotePostId: true }
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.userId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (!post || !post.sourceDomain || !post.remotePostId || !actor || actor.isRemote) {
		return false;
	}

	if (!actor.username) return false;
	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return false;

	await enqueueFederationEvent({
		targetDomain: post.sourceDomain,
		eventType: params.action === 'like' ? 'LikePost' : 'UnlikePost',
		payload: {
			actor: actorCard,
			remotePostId: post.remotePostId
		}
	});

	return true;
}

async function handleIncomingLike(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext,
	action: 'like' | 'unlike'
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const remotePostId = typeof payload.remotePostId === 'string' ? payload.remotePostId.trim() : '';
	if (!actor || !remotePostId) {
		throw new Error('Payload Like/Unlike invalide.');
	}

	const localPost = await db.query.posts.findFirst({
		where: and(eq(posts.id, remotePostId), isNull(posts.sourceDomain)),
		columns: { id: true, authorId: true }
	});
	if (!localPost) return;

	const remoteUser = await ensureRemoteUser(actor);
	if (await isBlockedBidirectional(remoteUser.id, localPost.authorId)) return;

	if (action === 'like') {
		await assertCanSeePost(remoteUser.id, localPost.id);
		await db.transaction(async (tx) => {
			const inserted = await tx
				.insert(postLikes)
				.values({ userId: remoteUser.id, postId: localPost.id })
				.onConflictDoNothing()
				.returning({ postId: postLikes.postId });

			if (inserted.length > 0) {
				await tx
					.update(posts)
					.set({ likesCount: sql`${posts.likesCount} + 1` })
					.where(eq(posts.id, localPost.id));

				sendNotification({
					recipientId: localPost.authorId,
					entityId: localPost.id,
					type: 'like',
					actorId: remoteUser.id
				});
			}
		});
	} else {
		await db.transaction(async (tx) => {
			const deleted = await tx
				.delete(postLikes)
				.where(and(eq(postLikes.userId, remoteUser.id), eq(postLikes.postId, localPost.id)))
				.returning({ postId: postLikes.postId });

			if (deleted.length > 0) {
				await tx
					.update(posts)
					.set({ likesCount: sql`GREATEST(0, ${posts.likesCount} - 1)` })
					.where(eq(posts.id, localPost.id));

				await removeUnreadNotification({
					actorId: remoteUser.id,
					entityId: localPost.id,
					type: 'like'
				});
			}
		});
	}
}

/**
 * Enregistre les handlers inbox pour les événements fédérés `LikePost` et `UnlikePost`.
 */
export function registerFederationLikeHandlers(): void {
	registerInboxHandler('LikePost', (payload, ctx) => handleIncomingLike(payload, ctx, 'like'));
	registerInboxHandler('UnlikePost', (payload, ctx) => handleIncomingLike(payload, ctx, 'unlike'));
}
