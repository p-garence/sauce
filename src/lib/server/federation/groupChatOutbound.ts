/**
 * @module server/federation/groupChatOutbound
 * @description Émission des événements de messagerie de groupe fédérée (sync, messages, actions admin).
 */

import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { chats, chatParticipants, user as userTable } from '#lib/server/db/schema/index.ts';
import { getLocalActorCard } from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain } from './identity';
import { enqueueFederationEvent } from './outbox';
import type { RemoteActorCard } from './types';

export type GroupChatAdminActionPayload =
	| {
			type: 'updateInfo';
			name: string;
			description: string | null;
			adminOnlyMessaging: boolean;
	  }
	| {
			type: 'addMember';
			targetHandle: string;
			makeAdmin: boolean;
	  }
	| {
			type: 'toggleAdmin';
			targetHandle: string;
			promote: boolean;
	  }
	| {
			type: 'removeMember';
			targetHandle: string;
	  };

interface SyncedParticipant {
	actor: RemoteActorCard;
	isAdmin: boolean;
}

export type GroupMessageEventType =
	'GroupChatMessage' | 'GroupChatMessageUpdate' | 'GroupChatMessageDelete';

/**
 * Indique si un salon de groupe est hébergé par une instance distante.
 */
export function isRemotelyHostedGroupChat(chat: {
	type: string;
	hostDomain?: string | null;
	remoteChatId?: string | null;
}): boolean {
	if (chat.type !== 'group' || !chat.hostDomain || !chat.remoteChatId) return false;
	return chat.hostDomain.toLowerCase() !== getLocalInstanceDomain().toLowerCase();
}

/**
 * Construit le handle complet `username@domain` d'un utilisateur local ou distant.
 */
export function buildUserFederationHandle(userRow: {
	username: string | null;
	isRemote: boolean;
	homeDomain: string | null;
}): string | null {
	if (!userRow.username) return null;
	if (userRow.isRemote) {
		if (userRow.username.includes('@')) return userRow.username.toLowerCase();
		if (userRow.homeDomain) {
			return `${userRow.username.toLowerCase()}@${userRow.homeDomain.toLowerCase()}`;
		}
		return null;
	}
	return `${userRow.username.toLowerCase()}@${getLocalInstanceDomain().toLowerCase()}`;
}

async function buildActorCardFromUserRow(row: {
	id: string;
	username: string | null;
	name: string | null;
	image: string | null;
	isRemote: boolean;
	homeDomain: string | null;
	remoteActorId: string | null;
}): Promise<RemoteActorCard | null> {
	if (!row.username) return null;
	if (!row.isRemote) {
		return getLocalActorCard(row.username);
	}
	if (!row.homeDomain) return null;
	const localUsername = row.username.includes('@') ? row.username.split('@')[0] : row.username;
	return {
		remoteActorId: row.remoteActorId || `https://${row.homeDomain}/actors/${localUsername}`,
		username: localUsername,
		homeDomain: row.homeDomain.toLowerCase(),
		name: row.name || localUsername,
		bio: null,
		avatarPath: null,
		isPublicProfile: true,
		requireFollowRequest: false
	};
}

export async function getRemoteParticipantDomains(chatId: string): Promise<string[]> {
	const rows = await db
		.selectDistinct({ homeDomain: userTable.homeDomain })
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(and(eq(chatParticipants.chatId, chatId), eq(userTable.isRemote, true)));

	return rows.map((r) => r.homeDomain).filter((d): d is string => Boolean(d));
}

async function enqueueGroupChatEvent(params: {
	chatId: string;
	senderId: string;
	eventType: GroupMessageEventType;
	extraPayload: Record<string, unknown>;
}): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const [chat, sender] = await Promise.all([
		db.query.chats.findFirst({ where: eq(chats.id, params.chatId) }),
		db.query.user.findFirst({
			where: eq(userTable.id, params.senderId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);
	if (!chat || chat.type !== 'group' || !sender || sender.isRemote || !sender.username) {
		return 0;
	}

	const actorCard = await getLocalActorCard(sender.username);
	if (!actorCard) return 0;

	const localDomain = getLocalInstanceDomain();
	if (isRemotelyHostedGroupChat(chat)) {
		await enqueueFederationEvent({
			targetDomain: chat.hostDomain!,
			eventType: params.eventType,
			payload: {
				actor: actorCard,
				hostDomain: chat.hostDomain,
				remoteChatId: chat.remoteChatId,
				...params.extraPayload
			}
		});
		return 1;
	}

	const targetDomains = await getRemoteParticipantDomains(chat.id);
	if (targetDomains.length === 0) return 0;

	const payload = {
		actor: actorCard,
		hostDomain: localDomain,
		remoteChatId: chat.id,
		...params.extraPayload
	};
	await Promise.all(
		targetDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: params.eventType,
				payload
			})
		)
	);
	return targetDomains.length;
}

/**
 * Diffuse l'état autoritaire d'un salon de groupe hébergé localement (`GroupChatSync`)
 * vers toutes les instances participantes (plus d'éventuels domaines dont le dernier membre vient d'être retiré).
 */
export async function broadcastGroupChatSync(
	chatId: string,
	extraTargetDomains: string[] = []
): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const chat = await db.query.chats.findFirst({
		where: eq(chats.id, chatId)
	});
	if (!chat || chat.type !== 'group' || isRemotelyHostedGroupChat(chat)) {
		return 0;
	}

	const participantRows = await db
		.select({
			isAdmin: chatParticipants.isAdmin,
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			image: userTable.image,
			isRemote: userTable.isRemote,
			homeDomain: userTable.homeDomain,
			remoteActorId: userTable.remoteActorId
		})
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(eq(chatParticipants.chatId, chatId));

	const remoteDomains = new Set<string>(
		extraTargetDomains.map((d) => d.trim().toLowerCase()).filter(Boolean)
	);
	for (const p of participantRows) {
		if (p.isRemote && p.homeDomain) {
			remoteDomains.add(p.homeDomain.toLowerCase());
		}
	}

	if (remoteDomains.size === 0) return 0;

	const localDomain = getLocalInstanceDomain();
	if (!chat.hostDomain || !chat.remoteChatId) {
		await db
			.update(chats)
			.set({ hostDomain: localDomain, remoteChatId: chat.id })
			.where(eq(chats.id, chat.id));
	}

	const participants: SyncedParticipant[] = [];
	for (const p of participantRows) {
		const card = await buildActorCardFromUserRow(p);
		if (card) {
			participants.push({ actor: card, isAdmin: p.isAdmin });
		}
	}

	const payload = {
		hostDomain: localDomain,
		remoteChatId: chat.id,
		name: chat.name || 'Groupe',
		description: chat.description ?? null,
		adminOnlyMessaging: Boolean(chat.adminOnlyMessaging),
		isEncrypted: Boolean(chat.isEncrypted),
		participants
	};

	await Promise.all(
		Array.from(remoteDomains).map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'GroupChatSync',
				payload
			})
		)
	);

	return remoteDomains.size;
}

/**
 * Envoie un message de groupe fédéré (vers l'instance hôte si le salon est distant,
 * ou en éventail vers les instances participantes si le salon est hébergé localement).
 */
export async function sendFederatedGroupMessage(params: {
	chatId: string;
	messageId: string;
	senderId: string;
	content: string;
	media?: {
		url: string;
		type: string;
		name?: string | null;
		size?: number | null;
	} | null;
	isEncrypted?: boolean;
	createdAt: Date;
}): Promise<number> {
	const localDomain = getLocalInstanceDomain();
	return enqueueGroupChatEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'GroupChatMessage',
		extraPayload: {
			remoteMessageId: params.messageId,
			content: params.content,
			media: params.media
				? {
						url: params.media.url,
						type: params.media.type,
						name: params.media.name ?? null,
						size: params.media.size ?? null,
						sourceDomain: localDomain
					}
				: null,
			isEncrypted: Boolean(params.isEncrypted),
			createdAt: params.createdAt.toISOString()
		}
	});
}

/**
 * Propage la modification d'un message de groupe fédéré.
 */
export async function sendFederatedGroupMessageUpdate(params: {
	chatId: string;
	messageId: string;
	senderId: string;
	content: string;
}): Promise<number> {
	return enqueueGroupChatEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'GroupChatMessageUpdate',
		extraPayload: {
			remoteMessageId: params.messageId,
			content: params.content
		}
	});
}

/**
 * Propage la suppression d'un message de groupe fédéré.
 */
export async function sendFederatedGroupMessageDelete(params: {
	chatId: string;
	messageId: string;
	senderId: string;
}): Promise<number> {
	return enqueueGroupChatEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'GroupChatMessageDelete',
		extraPayload: {
			remoteMessageId: params.messageId
		}
	});
}

/**
 * Notifie l'instance hôte qu'un participant local a quitté un salon de groupe distant.
 */
export async function sendFederatedGroupLeave(params: {
	chatId: string;
	userId: string;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [chat, userRow] = await Promise.all([
		db.query.chats.findFirst({ where: eq(chats.id, params.chatId) }),
		db.query.user.findFirst({
			where: eq(userTable.id, params.userId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);
	if (
		!chat ||
		!isRemotelyHostedGroupChat(chat) ||
		!userRow ||
		userRow.isRemote ||
		!userRow.username
	) {
		return false;
	}

	const actorCard = await getLocalActorCard(userRow.username);
	if (!actorCard) return false;

	await enqueueFederationEvent({
		targetDomain: chat.hostDomain!,
		eventType: 'GroupChatLeave',
		payload: {
			actor: actorCard,
			remoteChatId: chat.remoteChatId
		}
	});
	return true;
}

/**
 * Envoie une action d'administration effectuée par un admin distant vers l'instance hôte du groupe.
 */
export async function sendFederatedGroupAdminAction(params: {
	chatId: string;
	actorUserId: string;
	action: GroupChatAdminActionPayload;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [chat, actor] = await Promise.all([
		db.query.chats.findFirst({ where: eq(chats.id, params.chatId) }),
		db.query.user.findFirst({
			where: eq(userTable.id, params.actorUserId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);
	if (!chat || !isRemotelyHostedGroupChat(chat) || !actor || actor.isRemote || !actor.username) {
		return false;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return false;

	await enqueueFederationEvent({
		targetDomain: chat.hostDomain!,
		eventType: 'GroupChatAdminAction',
		payload: {
			actor: actorCard,
			remoteChatId: chat.remoteChatId,
			action: params.action
		}
	});
	return true;
}
