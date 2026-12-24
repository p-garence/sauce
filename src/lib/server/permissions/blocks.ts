/**
 * @module server/permissions/blocks
 * @description Gestion du blocage global entre utilisateurs (`user_blocks`) et filtres SQL associés.
 */

import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import {
	follows,
	userBlocks,
	chats,
	chatParticipants,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, not, exists, or, sql, type SQL } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
	sendFederatedFollowDecision,
	sendFederatedFollowEvent
} from '#lib/server/federation/follows.ts';

const blockCheckTable = alias(userBlocks, 'block_check');

/**
 * Condition SQL vérifiant qu'aucun blocage n'existe (dans un sens ou dans l'autre)
 * entre `viewerId` et la colonne utilisateur `targetUserColumn`.
 */
export function notBlockedSql(viewerId: string, targetUserColumn: AnyPgColumn): SQL {
	return not(
		exists(
			db
				.select({ blockerId: blockCheckTable.blockerId })
				.from(blockCheckTable)
				.where(
					or(
						and(
							eq(blockCheckTable.blockerId, viewerId),
							eq(blockCheckTable.blockedId, targetUserColumn)
						),
						and(
							eq(blockCheckTable.blockerId, targetUserColumn),
							eq(blockCheckTable.blockedId, viewerId)
						)
					)
				)
		)
	);
}

/**
 * Vérifie si un blocage existe dans un sens ou dans l'autre entre deux utilisateurs.
 */
export async function isBlockedBidirectional(
	userA?: string | null,
	userB?: string | null
): Promise<boolean> {
	if (!userA || !userB || userA === userB) return false;
	const row = await db.query.userBlocks.findFirst({
		where: or(
			and(eq(userBlocks.blockerId, userA), eq(userBlocks.blockedId, userB)),
			and(eq(userBlocks.blockerId, userB), eq(userBlocks.blockedId, userA))
		)
	});
	return Boolean(row);
}

/**
 * Vérifie si `blockerId` a bloqué `blockedId`.
 */
export async function hasBlockedUser(
	blockerId?: string | null,
	blockedId?: string | null
): Promise<boolean> {
	if (!blockerId || !blockedId || blockerId === blockedId) return false;
	const row = await db.query.userBlocks.findFirst({
		where: and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId))
	});
	return Boolean(row);
}

/**
 * Bloque globalement un utilisateur :
 * 1. Ajoute l'entrée dans `user_blocks`
 * 2. Supprime les abonnements mutuels dans `follows` et recalcule les compteurs
 * 3. Passe la discussion directe éventuelle en statut `'blocked'`
 */
export async function blockUserGlobal(blockerId: string, blockedId: string): Promise<void> {
	if (!blockerId || !blockedId || blockerId === blockedId) {
		throw error(400, 'Action de blocage invalide.');
	}

	let hadOutgoingFollow = false;
	let hadIncomingFollow = false;
	let blockedIsRemote = false;

	await db.transaction(async (tx) => {
		const [targetMeta, outgoingRel, incomingRel] = await Promise.all([
			tx.query.user.findFirst({
				where: eq(userTable.id, blockedId),
				columns: { isRemote: true }
			}),
			tx.query.follows.findFirst({
				where: and(eq(follows.followerId, blockerId), eq(follows.followingId, blockedId)),
				columns: { status: true }
			}),
			tx.query.follows.findFirst({
				where: and(eq(follows.followerId, blockedId), eq(follows.followingId, blockerId)),
				columns: { status: true }
			})
		]);
		blockedIsRemote = Boolean(targetMeta?.isRemote);
		hadOutgoingFollow = Boolean(outgoingRel);
		hadIncomingFollow = Boolean(incomingRel);

		await tx.insert(userBlocks).values({ blockerId, blockedId }).onConflictDoNothing();

		// Suppression des relations d'abonnement dans les deux sens
		await tx
			.delete(follows)
			.where(
				or(
					and(eq(follows.followerId, blockerId), eq(follows.followingId, blockedId)),
					and(eq(follows.followerId, blockedId), eq(follows.followingId, blockerId))
				)
			);

		// Recalcul exact des compteurs d'abonnés/abonnements pour les deux comptes
		for (const uid of [blockerId, blockedId]) {
			await tx.execute(sql`
				UPDATE "user"
				SET
					followers_count = (SELECT count(*)::int FROM follows WHERE following_id = ${uid} AND status = 'accepted'),
					following_count = (SELECT count(*)::int FROM follows WHERE follower_id = ${uid} AND status = 'accepted')
				WHERE id = ${uid}
			`);
		}

		// Si une conversation directe existe entre les deux, marquer la participation du bloqueur en 'blocked'
		const blockerChats = await tx
			.select({ chatId: chatParticipants.chatId })
			.from(chatParticipants)
			.innerJoin(chats, eq(chatParticipants.chatId, chats.id))
			.where(and(eq(chatParticipants.userId, blockerId), eq(chats.type, 'direct')));

		for (const { chatId } of blockerChats) {
			const otherInChat = await tx.query.chatParticipants.findFirst({
				where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, blockedId))
			});
			if (otherInChat) {
				await tx
					.update(chatParticipants)
					.set({ status: 'blocked' })
					.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, blockerId)));
			}
		}
	});

	if (blockedIsRemote && (hadOutgoingFollow || hadIncomingFollow)) {
		if (hadOutgoingFollow) {
			void sendFederatedFollowEvent({
				followerId: blockerId,
				targetId: blockedId,
				action: 'unfollow'
			}).catch((err) => console.error('[Federation] Erreur Unfollow lors du blocage:', err));
		}
		if (hadIncomingFollow) {
			void sendFederatedFollowDecision({
				targetLocalUserId: blockerId,
				remoteFollowerId: blockedId,
				action: 'refuse'
			}).catch((err) => console.error('[Federation] Erreur FollowReject lors du blocage:', err));
		}
	}
}

/**
 * Débloque globalement un utilisateur et rétablit le statut du chat direct éventuel.
 */
export async function unblockUserGlobal(blockerId: string, blockedId: string): Promise<void> {
	if (!blockerId || !blockedId) return;

	await db.transaction(async (tx) => {
		await tx
			.delete(userBlocks)
			.where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId)));

		const blockerChats = await tx
			.select({ chatId: chatParticipants.chatId })
			.from(chatParticipants)
			.innerJoin(chats, eq(chatParticipants.chatId, chats.id))
			.where(
				and(
					eq(chatParticipants.userId, blockerId),
					eq(chatParticipants.status, 'blocked'),
					eq(chats.type, 'direct')
				)
			);

		for (const { chatId } of blockerChats) {
			const otherInChat = await tx.query.chatParticipants.findFirst({
				where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, blockedId))
			});
			if (otherInChat) {
				await tx
					.update(chatParticipants)
					.set({ status: 'accepted' })
					.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, blockerId)));
			}
		}
	});
}

/**
 * Récupère la liste des utilisateurs bloqués par `blockerId`.
 */
export async function getBlockedUsersList(blockerId: string) {
	const rows = await db
		.select({
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			image: userTable.image,
			blockedAt: userBlocks.createdAt
		})
		.from(userBlocks)
		.innerJoin(userTable, eq(userBlocks.blockedId, userTable.id))
		.where(eq(userBlocks.blockerId, blockerId))
		.orderBy(sql`${userBlocks.createdAt} DESC`);

	return rows;
}
