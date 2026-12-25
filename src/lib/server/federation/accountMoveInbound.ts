/**
 * @module server/federation/accountMoveInbound
 * @description Handler Inbox `AccountMoved` : vérification double preuve Ed25519 et bascule des abonnés.
 */

import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { follows, user as userTable } from '#lib/server/db/schema/index.ts';
import { sendNotification } from '#lib/server/notifications.ts';
import { isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import {
	ensureKnownInstance,
	ensureRemoteUser,
	parseAndValidateRemoteActorCard,
	parseFederatedHandle,
	resolveRemoteActorByHandle
} from './actorResolver';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { normalizeInstanceDomain } from './network';
import { sendFederatedFollowEvent } from './follows';
import { verifyMoveTargetToken } from './accountMoveTokens';

async function handleIncomingAccountMoved(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const fromActor = parseAndValidateRemoteActorCard(payload.fromActor, ctx.sourceDomain);
	const fromHandle =
		typeof payload.fromHandle === 'string' ? payload.fromHandle.trim().toLowerCase() : '';
	const toHandle =
		typeof payload.toHandle === 'string' ? payload.toHandle.trim().toLowerCase() : '';
	const toDomain =
		typeof payload.toDomain === 'string' ? normalizeInstanceDomain(payload.toDomain) : '';
	const toActorId = typeof payload.toActorId === 'string' ? payload.toActorId.trim() : '';
	const moveToken = typeof payload.moveToken === 'string' ? payload.moveToken.trim() : '';

	if (!fromActor || !fromHandle || !toHandle || !toDomain || !toActorId || !moveToken) {
		throw new Error('Payload AccountMoved incomplet.');
	}

	const expectedFromHandle = `${fromActor.username}@${ctx.sourceDomain}`.toLowerCase();
	if (fromHandle !== expectedFromHandle) {
		throw new Error('Incohérence anti-spoofing sur fromHandle dans AccountMoved.');
	}

	const localDomain = getLocalInstanceDomain();

	// Récupérer la clé publique de B (si C a banni B, ensureKnownInstance lève une erreur et bloque le transfert)
	let targetPublicKey: string;
	if (toDomain === localDomain) {
		const identity = await getOrCreateInstanceIdentity();
		targetPublicKey = identity.publicKeyPem;
	} else {
		const targetInst = await ensureKnownInstance(toDomain);
		if (!targetInst.publicKey) {
			throw new Error(`Clé publique manquante pour l'instance cible "${toDomain}".`);
		}
		targetPublicKey = targetInst.publicKey;
	}

	const tokenCheck = verifyMoveTargetToken({
		token: moveToken,
		publicKeyPem: targetPublicKey,
		expectedFromHandle: fromHandle,
		expectedToHandle: toHandle
	});
	if (!tokenCheck.ok) {
		throw new Error(`Preuve de migration rejetée : ${tokenCheck.error}`);
	}

	// Marquer le compte distant d'origine en cache comme migré
	const oldRemoteUser = await ensureRemoteUser(fromActor);
	await db
		.update(userTable)
		.set({
			movedToHandle: toHandle,
			movedToActorId: toActorId,
			movedAt: new Date()
		})
		.where(eq(userTable.id, oldRemoteUser.id));

	// Cas 1 : Cette instance est la NOUVELLE instance cible B -> auto-accepter les abonnés certifiés
	if (toDomain === localDomain) {
		const targetLocalUsername = toHandle.split('@')[0];
		const targetLocalUser = await db.query.user.findFirst({
			where: and(
				eq(userTable.isRemote, false),
				sql`lower(${userTable.username}) = ${targetLocalUsername}`
			),
			columns: { id: true, authorizedMoveFromHandle: true }
		});
		if (
			!targetLocalUser ||
			(targetLocalUser.authorizedMoveFromHandle !== fromHandle &&
				targetLocalUser.authorizedMoveFromHandle !== '*')
		) {
			throw new Error("Ce compte local n'a pas autorisé cette migration.");
		}

		const transferredHandles = Array.isArray(payload.transferredLocalFollowerHandles)
			? payload.transferredLocalFollowerHandles.filter((h): h is string => typeof h === 'string')
			: [];

		for (const handle of transferredHandles.slice(0, 500)) {
			const parsedFollower = parseFederatedHandle(handle);
			if (!parsedFollower || parsedFollower.domain !== ctx.sourceDomain) continue;
			try {
				const remoteFollower = await resolveRemoteActorByHandle(handle);
				if (!remoteFollower) continue;
				const blocked = await isBlockedBidirectional(remoteFollower.id, targetLocalUser.id);
				if (blocked) continue;

				await db
					.insert(follows)
					.values({
						followerId: remoteFollower.id,
						followingId: targetLocalUser.id,
						status: 'accepted'
					})
					.onConflictDoUpdate({
						target: [follows.followerId, follows.followingId],
						set: { status: 'accepted' }
					});
			} catch {
				// Tolérance de panne individuelle
			}
		}

		// Recalcul du followersCount sur B
		const countRows = await db
			.select({ count: sql<number>`count(*)::int` })
			.from(follows)
			.where(and(eq(follows.followingId, targetLocalUser.id), eq(follows.status, 'accepted')));
		await db
			.update(userTable)
			.set({ followersCount: countRows[0]?.count ?? 0 })
			.where(eq(userTable.id, targetLocalUser.id));
		return;
	}

	// Cas 2 : Cette instance est une instance tierce C -> basculer nos abonnés locaux vers @new@B
	const targetRemoteUser = await resolveRemoteActorByHandle(toHandle);
	if (!targetRemoteUser) return;

	const localFollowers = await db
		.select({
			followerId: userTable.id,
			isRemote: userTable.isRemote,
			status: follows.status
		})
		.from(follows)
		.innerJoin(userTable, eq(follows.followerId, userTable.id))
		.where(eq(follows.followingId, oldRemoteUser.id));

	for (const row of localFollowers) {
		if (row.isRemote) continue;
		const blocked = await isBlockedBidirectional(row.followerId, targetRemoteUser.id);
		if (blocked) continue;

		await db
			.insert(follows)
			.values({
				followerId: row.followerId,
				followingId: targetRemoteUser.id,
				status: row.status
			})
			.onConflictDoNothing();

		await db
			.delete(follows)
			.where(
				and(eq(follows.followerId, row.followerId), eq(follows.followingId, oldRemoteUser.id))
			);

		await sendNotification({
			recipientId: row.followerId,
			actorId: targetRemoteUser.id,
			type: 'follow',
			actionState: 'accepted',
			content: `@${fromHandle} a migré vers @${toHandle}. Votre abonnement a été transféré automatiquement.`
		}).catch(() => {});

		await sendFederatedFollowEvent({
			followerId: row.followerId,
			targetId: targetRemoteUser.id,
			action: 'follow'
		}).catch(() => {});
	}
}

/**
 * Retourne un résumé sobre de l'instance locale et de son réseau fédéré (instances amies et bannies)
 * destiné aux membres connectés dans l'onglet Paramètres > Instance (aucun secret exposé).
 */

export function registerFederationAccountMoveHandlers(): void {
	registerInboxHandler('AccountMoved', handleIncomingAccountMoved);
}
