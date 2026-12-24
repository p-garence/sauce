/**
 * @module server/federation/comments
 * @description Commentaires inter-instances (`CreateComment`, `UpdateComment`, `DeleteComment`),
 * règles `commentVisibility` et relais vers les instances abonnées.
 */

import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import {
	commentLikes,
	comments,
	follows,
	posts,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { sendNotification } from '#lib/server/notifications.ts';
import { assertCanSeePost, isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { CommentVisibility, PostVisibility } from '#lib/types/index.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard,
	resolveRemoteActorByHandle
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { enqueueFederationEvent } from './outbox';
import { getDistinctRemoteFollowerDomains } from './postDelivery';

/**
 * Résout la visibilité effective des commentaires d'un post.
 */
export function resolveEffectiveCommentVisibility(
	postVisibility: PostVisibility,
	commentVisibility: CommentVisibility | null | undefined
): PostVisibility {
	if (!commentVisibility || commentVisibility === 'inherit') {
		return postVisibility;
	}
	return commentVisibility;
}

/**
 * Vérifie si `viewerId` a le droit de commenter `postId` :
 * - Vérifie l'accès au post (`assertCanSeePost`)
 * - Applique `commentVisibility` (`public` / `network` / `followers` / `private`)
 * - Bloque les commentaires d'un profil privé local sur un post d'une autre instance (Choix A)
 */
export async function assertCanCommentOnPost(viewerId: string, postId: string): Promise<void> {
	await assertCanSeePost(viewerId, postId);

	const [post, viewer] = await Promise.all([
		db.query.posts.findFirst({
			where: eq(posts.id, postId),
			columns: {
				id: true,
				authorId: true,
				visibility: true,
				commentVisibility: true,
				isFederated: true,
				sourceDomain: true
			}
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, viewerId),
			columns: {
				id: true,
				isRemote: true,
				profileVisibility: true
			}
		})
	]);

	if (!post || !viewer) {
		throw error(404, 'Publication introuvable.');
	}

	// Un profil privé local ne peut pas publier de commentaire sur un post hébergé sur une autre instance
	if (
		post.sourceDomain &&
		!viewer.isRemote &&
		viewer.profileVisibility?.isPublicProfile === false
	) {
		throw error(
			403,
			'Passez votre profil en public pour commenter une publication d’une autre instance.'
		);
	}

	if (post.authorId === viewerId) {
		return;
	}

	const effective = resolveEffectiveCommentVisibility(post.visibility, post.commentVisibility);

	if (effective === 'private') {
		throw error(403, 'Les commentaires sont désactivés sur cette publication.');
	}

	if (effective === 'network' && viewer.isRemote) {
		throw error(403, 'Les commentaires sur cette publication sont réservés à son instance locale.');
	}

	if (effective === 'followers') {
		const [rel] = await db
			.select({ status: follows.status })
			.from(follows)
			.where(
				and(
					eq(follows.followerId, viewerId),
					eq(follows.followingId, post.authorId),
					eq(follows.status, 'accepted')
				)
			)
			.limit(1);
		if (!rel) {
			throw error(403, 'Seuls les abonnés acceptés peuvent commenter cette publication.');
		}
	}
}

async function resolveParentRemoteCommentId(parentId?: string | null): Promise<string | null> {
	if (!parentId) return null;
	const parent = await db.query.comments.findFirst({
		where: eq(comments.id, parentId),
		columns: { id: true, remoteCommentId: true }
	});
	if (!parent) return null;
	return parent.remoteCommentId || parent.id;
}

async function fanOutCommentEventToFollowerDomains(params: {
	postAuthorId: string;
	eventType: 'CreateComment' | 'UpdateComment' | 'DeleteComment';
	payload: Record<string, unknown>;
	excludeDomain?: string;
}): Promise<boolean> {
	const followerDomains = (await getDistinctRemoteFollowerDomains(params.postAuthorId)).filter(
		(domain) => domain !== params.excludeDomain
	);
	if (followerDomains.length === 0) return false;

	await Promise.all(
		followerDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: params.eventType,
				payload: params.payload
			})
		)
	);
	return true;
}

/**
 * Envoie un événement `CreateComment` vers l'instance d'origine d'un post distant,
 * ou le diffuse aux instances abonnées si le post est local et fédérable (profil commentaire public).
 */
export async function sendFederatedCommentCreate(params: {
	commentId: string;
	postId: string;
	authorId: string;
	content: string;
	parentId?: string | null;
	createdAt: Date;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [post, actor, parentRemoteCommentId] = await Promise.all([
		db.query.posts.findFirst({
			where: eq(posts.id, params.postId),
			columns: {
				id: true,
				authorId: true,
				visibility: true,
				sourceDomain: true,
				remotePostId: true
			}
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.authorId),
			columns: { id: true, username: true, isRemote: true }
		}),
		resolveParentRemoteCommentId(params.parentId)
	]);

	if (!post || !actor || actor.isRemote || !actor.username) {
		return false;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard || !actorCard.isPublicProfile) return false;

	// Cas 1 : commentaire sur un post distant -> remonter vers son instance d'origine
	if (post.sourceDomain && post.remotePostId) {
		await enqueueFederationEvent({
			targetDomain: post.sourceDomain,
			eventType: 'CreateComment',
			payload: {
				actor: actorCard,
				remotePostId: post.remotePostId,
				remoteCommentId: params.commentId,
				parentRemoteCommentId,
				content: params.content,
				createdAt: params.createdAt.toISOString()
			}
		});
		return true;
	}

	// Cas 2 : commentaire public sur un post local fédérable -> diffuser aux instances abonnées
	if (!post.sourceDomain && (post.visibility === 'public' || post.visibility === 'followers')) {
		return fanOutCommentEventToFollowerDomains({
			postAuthorId: post.authorId,
			eventType: 'CreateComment',
			payload: {
				actor: actorCard,
				remotePostId: post.id,
				remoteCommentId: params.commentId,
				parentRemoteCommentId,
				content: params.content,
				createdAt: params.createdAt.toISOString()
			}
		});
	}

	return false;
}

/**
 * Envoie un événement `UpdateComment` vers l'instance d'origine (ou vers les instances abonnées si post local).
 */
export async function sendFederatedCommentUpdate(params: {
	commentId: string;
	postId: string;
	authorId: string;
	content: string;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [post, actor] = await Promise.all([
		db.query.posts.findFirst({
			where: eq(posts.id, params.postId),
			columns: {
				id: true,
				authorId: true,
				visibility: true,
				sourceDomain: true,
				remotePostId: true
			}
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.authorId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (!post || !actor || actor.isRemote || !actor.username) return false;

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard || !actorCard.isPublicProfile) return false;

	if (post.sourceDomain && post.remotePostId) {
		await enqueueFederationEvent({
			targetDomain: post.sourceDomain,
			eventType: 'UpdateComment',
			payload: {
				actor: actorCard,
				remotePostId: post.remotePostId,
				remoteCommentId: params.commentId,
				content: params.content
			}
		});
		return true;
	}

	if (!post.sourceDomain && (post.visibility === 'public' || post.visibility === 'followers')) {
		return fanOutCommentEventToFollowerDomains({
			postAuthorId: post.authorId,
			eventType: 'UpdateComment',
			payload: {
				actor: actorCard,
				remotePostId: post.id,
				remoteCommentId: params.commentId,
				content: params.content
			}
		});
	}

	return false;
}

/**
 * Envoie un événement `DeleteComment` vers l'instance d'origine d'un post fédéré (ou vers les instances abonnées si post local).
 */
export async function sendFederatedCommentDelete(params: {
	commentId: string;
	postId: string;
	authorId: string;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [post, actor] = await Promise.all([
		db.query.posts.findFirst({
			where: eq(posts.id, params.postId),
			columns: {
				id: true,
				authorId: true,
				visibility: true,
				sourceDomain: true,
				remotePostId: true
			}
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.authorId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (!post || !actor || actor.isRemote || !actor.username) {
		return false;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return false;

	if (post.sourceDomain && post.remotePostId) {
		await enqueueFederationEvent({
			targetDomain: post.sourceDomain,
			eventType: 'DeleteComment',
			payload: {
				actor: actorCard,
				remotePostId: post.remotePostId,
				remoteCommentId: params.commentId
			}
		});
		return true;
	}

	if (!post.sourceDomain && (post.visibility === 'public' || post.visibility === 'followers')) {
		return fanOutCommentEventToFollowerDomains({
			postAuthorId: post.authorId,
			eventType: 'DeleteComment',
			payload: {
				actor: actorCard,
				remotePostId: post.id,
				remoteCommentId: params.commentId
			}
		});
	}

	return false;
}

// --- Handlers entrants Inbox ---

async function resolveIncomingCommentTargetAndAuthor(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<{
	targetPost: { id: string; authorId: string; sourceDomain: string | null };
	remoteUser: { id: string; username: string; homeDomain: string };
	commentOriginDomain: string;
	directActorCard: ReturnType<typeof parseAndValidateRemoteActorCard>;
} | null> {
	const remotePostId = typeof payload.remotePostId === 'string' ? payload.remotePostId.trim() : '';
	if (!remotePostId) return null;

	// Le post ciblé est soit un post local d'origine, soit un post distant matérialisé provenant de ctx.sourceDomain
	const targetPost = await db.query.posts.findFirst({
		where: or(
			and(
				isValidUuid(remotePostId) ? eq(posts.id, remotePostId) : sql`false`,
				isNull(posts.sourceDomain)
			),
			and(eq(posts.sourceDomain, ctx.sourceDomain), eq(posts.remotePostId, remotePostId))
		),
		columns: { id: true, authorId: true, sourceDomain: true }
	});
	if (!targetPost) return null;

	const localDomain = getLocalInstanceDomain();
	const directActorCard = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	if (directActorCard) {
		const remoteUser = await ensureRemoteUser(directActorCard);
		return {
			targetPost,
			remoteUser,
			commentOriginDomain: ctx.sourceDomain,
			directActorCard
		};
	}

	// Cas de relais par l'instance d'origine du post pour un commentaire d'une instance tierce C
	if (
		targetPost.sourceDomain === ctx.sourceDomain &&
		typeof payload.authorHandle === 'string' &&
		payload.authorHandle.includes('@')
	) {
		const handleDomain = payload.authorHandle.split('@')[1]?.trim().toLowerCase() || '';
		if (handleDomain === localDomain.toLowerCase()) {
			// Commentaire créé initialement par notre propre instance : déjà présent localement
			return null;
		}
		const resolved = await resolveRemoteActorByHandle(payload.authorHandle).catch(() => null);
		if (!resolved) return null;
		return {
			targetPost,
			remoteUser: {
				id: resolved.id,
				username: resolved.username,
				homeDomain: resolved.homeDomain
			},
			commentOriginDomain: resolved.homeDomain,
			directActorCard: null
		};
	}

	return null;
}

async function handleIncomingCreateComment(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteCommentId =
		typeof payload.remoteCommentId === 'string' ? payload.remoteCommentId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';
	if (!remoteCommentId || !content) {
		throw new Error('Payload CreateComment invalide.');
	}

	const resolved = await resolveIncomingCommentTargetAndAuthor(payload, ctx);
	if (!resolved) return;

	const { targetPost, remoteUser, commentOriginDomain, directActorCard } = resolved;
	if (directActorCard && !directActorCard.isPublicProfile) {
		throw new Error('Les commentaires de profils privés externes ne sont pas acceptés.');
	}

	if (await isBlockedBidirectional(remoteUser.id, targetPost.authorId)) return;

	if (!targetPost.sourceDomain) {
		await assertCanCommentOnPost(remoteUser.id, targetPost.id);
	}

	const parentRemoteId =
		typeof payload.parentRemoteCommentId === 'string' ? payload.parentRemoteCommentId.trim() : '';
	let parentId: string | null = null;
	let parentAuthorId: string | null = null;
	if (parentRemoteId) {
		const parentRow = await db.query.comments.findFirst({
			where: and(
				eq(comments.postId, targetPost.id),
				or(
					isValidUuid(parentRemoteId) ? eq(comments.id, parentRemoteId) : sql`false`,
					eq(comments.remoteCommentId, parentRemoteId)
				)
			),
			columns: { id: true, authorId: true }
		});
		if (parentRow) {
			parentId = parentRow.id;
			parentAuthorId = parentRow.authorId;
		}
	}

	const parsedDate =
		typeof payload.createdAt === 'string' ? new Date(payload.createdAt) : new Date();
	const createdAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

	let didInsert = false;
	await db.transaction(async (tx) => {
		const inserted = await tx
			.insert(comments)
			.values({
				postId: targetPost.id,
				authorId: remoteUser.id,
				parentId,
				content: content.slice(0, 2000),
				sourceDomain: commentOriginDomain,
				remoteCommentId,
				createdAt
			})
			.onConflictDoNothing()
			.returning({ id: comments.id });

		if (inserted.length > 0) {
			didInsert = true;
			await tx
				.update(posts)
				.set({ commentsCount: sql`${posts.commentsCount} + 1` })
				.where(eq(posts.id, targetPost.id));

			if (!targetPost.sourceDomain) {
				sendNotification({
					recipientId: targetPost.authorId,
					entityId: targetPost.id,
					type: 'comment',
					actorId: remoteUser.id,
					content: `a commenté : "${content.slice(0, 60)}"`
				});
			}
			if (
				parentAuthorId &&
				parentAuthorId !== targetPost.authorId &&
				parentAuthorId !== remoteUser.id
			) {
				const parentUser = await tx.query.user.findFirst({
					where: eq(userTable.id, parentAuthorId),
					columns: { isRemote: true }
				});
				if (parentUser && !parentUser.isRemote) {
					sendNotification({
						recipientId: parentAuthorId,
						entityId: targetPost.id,
						type: 'comment',
						actorId: remoteUser.id,
						content: `a répondu : "${content.slice(0, 60)}"`
					});
				}
			}
		}
	});

	// Si nous sommes l'instance d'origine du post, relayer le commentaire public aux autres instances abonnées
	if (didInsert && !targetPost.sourceDomain) {
		await fanOutCommentEventToFollowerDomains({
			postAuthorId: targetPost.authorId,
			eventType: 'CreateComment',
			excludeDomain: ctx.sourceDomain,
			payload: {
				remotePostId: targetPost.id,
				remoteCommentId,
				parentRemoteCommentId: parentRemoteId || null,
				authorHandle: remoteUser.username,
				content: content.slice(0, 2000),
				createdAt: createdAt.toISOString()
			}
		});
	}
}

async function handleIncomingUpdateComment(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteCommentId =
		typeof payload.remoteCommentId === 'string' ? payload.remoteCommentId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';
	if (!remoteCommentId || !content) {
		throw new Error('Payload UpdateComment invalide.');
	}

	const resolved = await resolveIncomingCommentTargetAndAuthor(payload, ctx);
	if (!resolved) return;

	const { targetPost, remoteUser, commentOriginDomain } = resolved;

	const existing = await db.query.comments.findFirst({
		where: and(
			eq(comments.postId, targetPost.id),
			eq(comments.sourceDomain, commentOriginDomain),
			eq(comments.remoteCommentId, remoteCommentId),
			eq(comments.authorId, remoteUser.id)
		),
		columns: { id: true, content: true }
	});
	if (!existing || existing.content === '[deleted]') return;

	await db
		.update(comments)
		.set({ content: content.slice(0, 2000), updatedAt: new Date() })
		.where(eq(comments.id, existing.id));

	if (!targetPost.sourceDomain) {
		await fanOutCommentEventToFollowerDomains({
			postAuthorId: targetPost.authorId,
			eventType: 'UpdateComment',
			excludeDomain: ctx.sourceDomain,
			payload: {
				remotePostId: targetPost.id,
				remoteCommentId,
				authorHandle: remoteUser.username,
				content: content.slice(0, 2000)
			}
		});
	}
}

async function handleIncomingDeleteComment(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteCommentId =
		typeof payload.remoteCommentId === 'string' ? payload.remoteCommentId.trim() : '';
	if (!remoteCommentId) {
		throw new Error('Payload DeleteComment invalide.');
	}

	let commentOriginDomain = ctx.sourceDomain;
	let authorId: string | null;
	let authorUsername: string | null;

	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	if (actor) {
		const remoteUser = await db.query.user.findFirst({
			where: and(
				eq(userTable.remoteActorId, actor.remoteActorId),
				eq(userTable.homeDomain, ctx.sourceDomain)
			),
			columns: { id: true, username: true }
		});
		if (!remoteUser) return;
		authorId = remoteUser.id;
		authorUsername = remoteUser.username;
	} else if (typeof payload.authorHandle === 'string' && payload.authorHandle.includes('@')) {
		const remoteUser = await db.query.user.findFirst({
			where: and(eq(userTable.username, payload.authorHandle), eq(userTable.isRemote, true)),
			columns: { id: true, username: true, homeDomain: true }
		});
		if (!remoteUser || !remoteUser.homeDomain) return;
		authorId = remoteUser.id;
		authorUsername = remoteUser.username;
		commentOriginDomain = remoteUser.homeDomain;
	} else {
		throw new Error('Payload DeleteComment invalide.');
	}

	const existing = await db.query.comments.findFirst({
		where: and(
			eq(comments.sourceDomain, commentOriginDomain),
			eq(comments.remoteCommentId, remoteCommentId),
			eq(comments.authorId, authorId)
		)
	});
	if (!existing || existing.content === '[deleted]') return;

	const targetPost = await db.query.posts.findFirst({
		where: eq(posts.id, existing.postId),
		columns: { id: true, authorId: true, sourceDomain: true }
	});

	await db.transaction(async (tx) => {
		const childReplies = await tx
			.select({ id: comments.id })
			.from(comments)
			.where(eq(comments.parentId, existing.id));

		if (childReplies.length > 0) {
			await tx.delete(commentLikes).where(eq(commentLikes.commentId, existing.id));
			await tx
				.update(comments)
				.set({ content: '[deleted]', likesCount: 0, updatedAt: new Date() })
				.where(eq(comments.id, existing.id));
		} else {
			await tx.delete(comments).where(eq(comments.id, existing.id));
		}

		await tx
			.update(posts)
			.set({ commentsCount: sql`GREATEST(${posts.commentsCount} - 1, 0)` })
			.where(eq(posts.id, existing.postId));
	});

	if (targetPost && !targetPost.sourceDomain && authorUsername) {
		await fanOutCommentEventToFollowerDomains({
			postAuthorId: targetPost.authorId,
			eventType: 'DeleteComment',
			excludeDomain: ctx.sourceDomain,
			payload: {
				remotePostId: targetPost.id,
				remoteCommentId,
				authorHandle: authorUsername
			}
		});
	}
}

/**
 * Enregistre les handlers inbox pour les événements fédérés de commentaires (Create/Update/Delete).
 */
export function registerFederationCommentHandlers(): void {
	registerInboxHandler('CreateComment', handleIncomingCreateComment);
	registerInboxHandler('UpdateComment', handleIncomingUpdateComment);
	registerInboxHandler('DeleteComment', handleIncomingDeleteComment);
}
