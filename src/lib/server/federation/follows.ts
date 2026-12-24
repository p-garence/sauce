/**
 * @module server/federation/follows
 * @description Gestion des abonnements inter-instances (FollowRequest, FollowAccept, FollowReject, Unfollow)
 * et calcul de la priorité d'affichage des demandes (local -> instances amies -> instances externes).
 */

import { db } from '#lib/server/db/index.ts';
import {
	follows,
	instances,
	notifications,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, sql } from 'drizzle-orm';
import { sendNotification } from '#lib/server/notifications.ts';
import { isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { enqueueFederationEvent } from './outbox';
import { computeRequestOriginPriority } from './helpers';

export { computeRequestOriginPriority };

/**
 * Envoie un événement fédéré (`FollowRequest` ou `Unfollow`) lorsqu'un utilisateur local
 * suit ou se désabonne d'un utilisateur distant (`isRemote: true`).
 */
export async function sendFederatedFollowEvent(params: {
	followerId: string;
	targetId: string;
	action: 'follow' | 'unfollow' | 'cancel';
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [follower, target] = await Promise.all([
		db.query.user.findFirst({
			where: eq(userTable.id, params.followerId),
			columns: { id: true, username: true, isRemote: true }
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.targetId),
			columns: { id: true, username: true, isRemote: true, homeDomain: true, remoteActorId: true }
		})
	]);

	if (
		!follower ||
		follower.isRemote ||
		!target ||
		!target.isRemote ||
		!target.homeDomain ||
		!target.username
	) {
		return false;
	}

	const actorCard = await getLocalActorCard(follower.username);
	if (!actorCard) return false;

	const targetUsername = target.username.includes('@')
		? target.username.split('@')[0]
		: target.username;

	const eventType = params.action === 'follow' ? 'FollowRequest' : 'Unfollow';

	await enqueueFederationEvent({
		targetDomain: target.homeDomain,
		eventType,
		payload: {
			actor: actorCard,
			targetUsername,
			targetActorId: target.remoteActorId
		}
	});

	return true;
}

/**
 * Envoie `FollowAccept` ou `FollowReject` vers l'instance d'un abonné distant
 * lorsque l'utilisateur local confirme ou refuse sa demande d'abonnement.
 */
export async function sendFederatedFollowDecision(params: {
	targetLocalUserId: string;
	remoteFollowerId: string;
	action: 'accept' | 'refuse';
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [localTarget, remoteFollower] = await Promise.all([
		db.query.user.findFirst({
			where: eq(userTable.id, params.targetLocalUserId),
			columns: { id: true, username: true, isRemote: true }
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.remoteFollowerId),
			columns: { id: true, username: true, isRemote: true, homeDomain: true, remoteActorId: true }
		})
	]);

	if (
		!localTarget ||
		localTarget.isRemote ||
		!remoteFollower ||
		!remoteFollower.isRemote ||
		!remoteFollower.homeDomain ||
		!remoteFollower.username
	) {
		return false;
	}

	const targetActorCard = await getLocalActorCard(localTarget.username);
	if (!targetActorCard) return false;

	const followerUsername = remoteFollower.username.includes('@')
		? remoteFollower.username.split('@')[0]
		: remoteFollower.username;

	await enqueueFederationEvent({
		targetDomain: remoteFollower.homeDomain,
		eventType: params.action === 'accept' ? 'FollowAccept' : 'FollowReject',
		payload: {
			targetActor: targetActorCard,
			followerUsername,
			followerActorId: remoteFollower.remoteActorId
		}
	});

	return true;
}

/**
 * Propage la carte d'acteur à jour (`ActorUpdate`, ex: passage profil public <-> privé, changement de nom/avatar)
 * vers toutes les instances distantes ayant une relation avec cet utilisateur ou amies avec cette instance.
 */
export async function sendFederatedActorUpdate(userId: string): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const localUser = await db.query.user.findFirst({
		where: and(eq(userTable.id, userId), eq(userTable.isRemote, false)),
		columns: { id: true, username: true, isBanned: true }
	});
	if (!localUser || !localUser.username || localUser.isBanned) return 0;

	const actorCard = await getLocalActorCard(localUser.username);
	if (!actorCard) return 0;

	const [followerDomains, followingDomains, friendDomains] = await Promise.all([
		db
			.selectDistinct({ domain: userTable.homeDomain })
			.from(follows)
			.innerJoin(userTable, eq(follows.followerId, userTable.id))
			.where(and(eq(follows.followingId, userId), eq(userTable.isRemote, true))),
		db
			.selectDistinct({ domain: userTable.homeDomain })
			.from(follows)
			.innerJoin(userTable, eq(follows.followingId, userTable.id))
			.where(and(eq(follows.followerId, userId), eq(userTable.isRemote, true))),
		db
			.select({ domain: instances.domain })
			.from(instances)
			.where(eq(instances.friendshipStatus, 'accepted'))
	]);

	const targetDomains = new Set<string>();
	for (const row of [...followerDomains, ...followingDomains, ...friendDomains]) {
		if (row.domain) targetDomains.add(row.domain);
	}
	if (targetDomains.size === 0) return 0;

	await Promise.all(
		Array.from(targetDomains).map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'ActorUpdate',
				payload: { actor: actorCard }
			})
		)
	);

	return targetDomains.size;
}

async function handleIncomingActorUpdate(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	if (!actor) {
		throw new Error('Payload ActorUpdate invalide.');
	}

	const existing = await db.query.user.findFirst({
		where: and(
			eq(userTable.remoteActorId, actor.remoteActorId),
			eq(userTable.homeDomain, ctx.sourceDomain)
		),
		columns: { id: true }
	});
	if (!existing) return;

	await ensureRemoteUser(actor);
}

async function handleIncomingFollowRequest(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const targetUsername =
		typeof payload.targetUsername === 'string' ? payload.targetUsername.trim().toLowerCase() : '';

	if (!actor || !targetUsername) {
		throw new Error('Payload FollowRequest invalide.');
	}

	const localTarget = await db.query.user.findFirst({
		where: and(
			eq(userTable.username, targetUsername),
			eq(userTable.isRemote, false),
			eq(userTable.isBanned, false)
		),
		columns: { id: true, username: true, profileVisibility: true }
	});

	if (!localTarget) {
		throw new Error('Utilisateur cible introuvable.');
	}

	const remoteFollower = await ensureRemoteUser(actor);

	if (await isBlockedBidirectional(remoteFollower.id, localTarget.id)) {
		await sendFederatedFollowDecision({
			targetLocalUserId: localTarget.id,
			remoteFollowerId: remoteFollower.id,
			action: 'refuse'
		});
		return;
	}

	const requiresRequest =
		Boolean(localTarget.profileVisibility?.requireFollowRequest) ||
		localTarget.profileVisibility?.isPublicProfile === false;
	const newStatus = requiresRequest ? 'pending' : 'accepted';

	let insertedRow = false;
	await db.transaction(async (tx) => {
		const inserted = await tx
			.insert(follows)
			.values({
				followerId: remoteFollower.id,
				followingId: localTarget.id,
				status: newStatus
			})
			.onConflictDoNothing()
			.returning();

		if (inserted.length > 0) {
			insertedRow = true;
			if (newStatus === 'accepted') {
				await tx
					.update(userTable)
					.set({ followingCount: sql`${userTable.followingCount} + 1` })
					.where(eq(userTable.id, remoteFollower.id));

				await tx
					.update(userTable)
					.set({ followersCount: sql`${userTable.followersCount} + 1` })
					.where(eq(userTable.id, localTarget.id));
			}
		}
	});

	if (insertedRow) {
		sendNotification({
			recipientId: localTarget.id,
			type: 'follow',
			actorId: remoteFollower.id,
			content: requiresRequest ? 'a demandé à vous suivre.' : 'vous suit !',
			actionState: requiresRequest ? 'pending' : null
		});
	}

	if (newStatus === 'accepted') {
		await sendFederatedFollowDecision({
			targetLocalUserId: localTarget.id,
			remoteFollowerId: remoteFollower.id,
			action: 'accept'
		});
	}
}

async function handleIncomingFollowAccept(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const targetActor = parseAndValidateRemoteActorCard(payload.targetActor, ctx.sourceDomain);
	const followerUsername =
		typeof payload.followerUsername === 'string'
			? payload.followerUsername.trim().toLowerCase()
			: '';

	if (!targetActor || !followerUsername) {
		throw new Error('Payload FollowAccept invalide.');
	}

	const localFollower = await db.query.user.findFirst({
		where: and(eq(userTable.username, followerUsername), eq(userTable.isRemote, false)),
		columns: { id: true }
	});
	if (!localFollower) return;

	const remoteTarget = await ensureRemoteUser(targetActor);

	let becameAccepted = false;
	await db.transaction(async (tx) => {
		const updated = await tx
			.update(follows)
			.set({ status: 'accepted' })
			.where(
				and(
					eq(follows.followerId, localFollower.id),
					eq(follows.followingId, remoteTarget.id),
					eq(follows.status, 'pending')
				)
			)
			.returning();

		if (updated.length > 0) {
			becameAccepted = true;
			await tx
				.update(userTable)
				.set({ followingCount: sql`${userTable.followingCount} + 1` })
				.where(eq(userTable.id, localFollower.id));

			await tx
				.update(userTable)
				.set({ followersCount: sql`${userTable.followersCount} + 1` })
				.where(eq(userTable.id, remoteTarget.id));
		}
	});

	if (becameAccepted) {
		sendNotification({
			recipientId: localFollower.id,
			type: 'follow',
			actorId: remoteTarget.id,
			content: "a accepté votre demande d'abonnement."
		});
	}
}

async function handleIncomingFollowReject(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const targetActor = parseAndValidateRemoteActorCard(payload.targetActor, ctx.sourceDomain);
	const followerUsername =
		typeof payload.followerUsername === 'string'
			? payload.followerUsername.trim().toLowerCase()
			: '';

	if (!targetActor || !followerUsername) {
		throw new Error('Payload FollowReject invalide.');
	}

	const localFollower = await db.query.user.findFirst({
		where: and(eq(userTable.username, followerUsername), eq(userTable.isRemote, false)),
		columns: { id: true }
	});
	if (!localFollower) return;

	const remoteTarget = await db.query.user.findFirst({
		where: and(
			eq(userTable.remoteActorId, targetActor.remoteActorId),
			eq(userTable.homeDomain, ctx.sourceDomain)
		),
		columns: { id: true }
	});
	if (!remoteTarget) return;

	await db.transaction(async (tx) => {
		const deleted = await tx
			.delete(follows)
			.where(
				and(eq(follows.followerId, localFollower.id), eq(follows.followingId, remoteTarget.id))
			)
			.returning();

		if (deleted.length > 0 && deleted[0].status === 'accepted') {
			await tx
				.update(userTable)
				.set({ followingCount: sql`GREATEST(${userTable.followingCount} - 1, 0)` })
				.where(eq(userTable.id, localFollower.id));

			await tx
				.update(userTable)
				.set({ followersCount: sql`GREATEST(${userTable.followersCount} - 1, 0)` })
				.where(eq(userTable.id, remoteTarget.id));
		}
	});
}

async function handleIncomingUnfollow(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const targetUsername =
		typeof payload.targetUsername === 'string' ? payload.targetUsername.trim().toLowerCase() : '';

	if (!actor || !targetUsername) {
		throw new Error('Payload Unfollow invalide.');
	}

	const [localTarget, remoteFollower] = await Promise.all([
		db.query.user.findFirst({
			where: and(eq(userTable.username, targetUsername), eq(userTable.isRemote, false)),
			columns: { id: true }
		}),
		db.query.user.findFirst({
			where: and(
				eq(userTable.remoteActorId, actor.remoteActorId),
				eq(userTable.homeDomain, ctx.sourceDomain)
			),
			columns: { id: true }
		})
	]);

	if (!localTarget || !remoteFollower) return;

	await db.transaction(async (tx) => {
		const deleted = await tx
			.delete(follows)
			.where(
				and(eq(follows.followerId, remoteFollower.id), eq(follows.followingId, localTarget.id))
			)
			.returning();

		if (deleted.length > 0 && deleted[0].status === 'accepted') {
			await tx
				.update(userTable)
				.set({ followingCount: sql`GREATEST(${userTable.followingCount} - 1, 0)` })
				.where(eq(userTable.id, remoteFollower.id));

			await tx
				.update(userTable)
				.set({ followersCount: sql`GREATEST(${userTable.followersCount} - 1, 0)` })
				.where(eq(userTable.id, localTarget.id));
		}

		// Nettoyer l'éventuelle notification de demande en attente
		await tx
			.delete(notifications)
			.where(
				and(
					eq(notifications.recipientId, localTarget.id),
					eq(notifications.actorId, remoteFollower.id),
					eq(notifications.type, 'follow'),
					eq(notifications.actionState, 'pending')
				)
			);
	});
}

/**
 * Enrichit et trie une liste de demandes d'abonnement en attente :
 * 1. Instance locale -> 2. Instances amies -> 3. Autres instances externes.
 */
export async function sortRequestsByOriginPriority<
	T extends { isRemote?: boolean | null; homeDomain?: string | null; createdAt: Date }
>(items: T[]): Promise<Array<T & { originTier: 'local' | 'friend' | 'external' }>> {
	if (items.length === 0) return [];

	const friendDomains = new Set<string>();
	const hasRemote = items.some((item) => item.isRemote && item.homeDomain);

	if (hasRemote) {
		const friendRows = await db
			.select({ domain: instances.domain })
			.from(instances)
			.where(eq(instances.friendshipStatus, 'accepted'));
		for (const row of friendRows) {
			friendDomains.add(row.domain);
		}
	}

	const localDomain = getLocalInstanceDomain();

	return items
		.map((item) => {
			const isRemote = Boolean(item.isRemote && item.homeDomain && item.homeDomain !== localDomain);
			const isFriend = Boolean(isRemote && item.homeDomain && friendDomains.has(item.homeDomain));
			const originTier: 'local' | 'friend' | 'external' = !isRemote
				? 'local'
				: isFriend
					? 'friend'
					: 'external';
			return {
				item,
				originTier,
				priority: computeRequestOriginPriority({ isRemote, isFriendInstance: isFriend })
			};
		})
		.sort((a, b) => {
			if (a.priority !== b.priority) return a.priority - b.priority;
			return b.item.createdAt.getTime() - a.item.createdAt.getTime();
		})
		.map(({ item, originTier }) => ({
			...item,
			originTier
		}));
}

/**
 * Enregistre les handlers inbox pour les événements fédérés d'abonnements et de mises à jour d'acteur.
 */
export function registerFederationFollowHandlers(): void {
	registerInboxHandler('ActorUpdate', handleIncomingActorUpdate);
	registerInboxHandler('FollowRequest', handleIncomingFollowRequest);
	registerInboxHandler('FollowAccept', handleIncomingFollowAccept);
	registerInboxHandler('FollowReject', handleIncomingFollowReject);
	registerInboxHandler('Unfollow', handleIncomingUnfollow);
}
