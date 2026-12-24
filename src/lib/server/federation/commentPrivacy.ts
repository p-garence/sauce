/**
 * @module server/federation/commentPrivacy
 * @description Révocation et restauration non destructives des commentaires externes
 * lorsqu'un utilisateur local bascule entre profil public et profil privé.
 */

import { db } from '#lib/server/db/index.ts';
import {
	comments,
	federationOutbox,
	posts,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { getLocalActorCard } from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { kickOutbox } from './outbox';

/**
 * Lorsqu'un utilisateur local passe en profil privé (`isPublicProfile: true -> false`),
 * retire ses commentaires des instances externes (`DeleteComment`) tout en conservant
 * la copie locale avec `revokedRemotelyAt = now()` (non destructif), en 1 lot SQL.
 */
export async function revokeExternalCommentsForPrivateProfile(userId: string): Promise<number> {
	const [config, rows, actor] = await Promise.all([
		getFederationCacheConfig(),
		db
			.select({
				commentId: comments.id,
				sourceDomain: posts.sourceDomain,
				remotePostId: posts.remotePostId
			})
			.from(comments)
			.innerJoin(posts, eq(comments.postId, posts.id))
			.where(
				and(
					eq(comments.authorId, userId),
					isNotNull(posts.sourceDomain),
					isNotNull(posts.remotePostId),
					isNull(comments.revokedRemotelyAt),
					ne(comments.content, '[deleted]')
				)
			),
		db.query.user.findFirst({
			where: eq(userTable.id, userId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (rows.length === 0) return 0;

	const now = new Date();
	const commentIds = rows.map((r) => r.commentId);

	const actorCard =
		config.enabled && actor && !actor.isRemote && actor.username
			? await getLocalActorCard(actor.username)
			: null;

	if (actorCard) {
		const outboxRows = rows
			.filter((r): r is typeof r & { sourceDomain: string; remotePostId: string } =>
				Boolean(r.sourceDomain && r.remotePostId)
			)
			.map((r) => ({
				targetDomain: r.sourceDomain,
				eventType: 'DeleteComment' as const,
				payload: {
					actor: actorCard,
					remotePostId: r.remotePostId,
					remoteCommentId: r.commentId
				},
				status: 'pending',
				attempts: 0,
				nextRetryAt: now
			}));

		if (outboxRows.length > 0) {
			await db.insert(federationOutbox).values(outboxRows);
		}
	}

	await db.update(comments).set({ revokedRemotelyAt: now }).where(inArray(comments.id, commentIds));

	if (actorCard) {
		kickOutbox();
	}

	return rows.length;
}

/**
 * Compte les commentaires locaux précédemment retirés d'instances externes (pour la case à cocher au retour en public).
 */
export async function countRevokedExternalComments(userId: string): Promise<number> {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(comments)
		.innerJoin(posts, eq(comments.postId, posts.id))
		.where(
			and(
				eq(comments.authorId, userId),
				isNotNull(posts.sourceDomain),
				isNotNull(comments.revokedRemotelyAt),
				ne(comments.content, '[deleted]')
			)
		);
	return row?.count ?? 0;
}

/**
 * Republie sur les instances externes les commentaires précédemment révoqués lorsque l'utilisateur
 * coche explicitement la restauration en repassant son profil en public (Choix 2), en 1 lot SQL.
 */
export async function restoreExternalCommentsForPublicProfile(userId: string): Promise<number> {
	const [config, rows, actor] = await Promise.all([
		getFederationCacheConfig(),
		db
			.select({
				commentId: comments.id,
				content: comments.content,
				createdAt: comments.createdAt,
				sourceDomain: posts.sourceDomain,
				remotePostId: posts.remotePostId
			})
			.from(comments)
			.innerJoin(posts, eq(comments.postId, posts.id))
			.where(
				and(
					eq(comments.authorId, userId),
					isNotNull(posts.sourceDomain),
					isNotNull(posts.remotePostId),
					isNotNull(comments.revokedRemotelyAt),
					ne(comments.content, '[deleted]')
				)
			),
		db.query.user.findFirst({
			where: eq(userTable.id, userId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (rows.length === 0 || !config.enabled || !actor || actor.isRemote || !actor.username) {
		return 0;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return 0;

	const now = new Date();
	const validRows = rows.filter(
		(r): r is typeof r & { sourceDomain: string; remotePostId: string } =>
			Boolean(r.sourceDomain && r.remotePostId)
	);
	if (validRows.length === 0) return 0;

	await db.insert(federationOutbox).values(
		validRows.map((r) => ({
			targetDomain: r.sourceDomain,
			eventType: 'CreateComment' as const,
			payload: {
				actor: actorCard,
				remotePostId: r.remotePostId,
				remoteCommentId: r.commentId,
				content: r.content,
				createdAt: r.createdAt.toISOString()
			},
			status: 'pending',
			attempts: 0,
			nextRetryAt: now
		}))
	);

	await db
		.update(comments)
		.set({ revokedRemotelyAt: null })
		.where(
			inArray(
				comments.id,
				validRows.map((r) => r.commentId)
			)
		);

	kickOutbox();

	return validRows.length;
}
