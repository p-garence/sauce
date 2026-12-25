/**
 * @module server/federation/dm
 * @description Messagerie directe (DM 1-à-1 texte) inter-instances (`DirectMessage`) :
 * envoi signé via Outbox, réception idempotente via Inbox, mise en « Demande de message » forcée
 * pour les instances externes non amies (anti-spam) et notification SSE/push.
 */

import { db, client } from '#lib/server/db/index.ts';
import {
	chats,
	chatParticipants,
	messages,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, ne, sql } from 'drizzle-orm';
import { isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import { getOrCreateDirectChat } from '#lib/server/chat/conversations.ts';
import { sendPushNotification } from '#lib/server/push.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { resolveRecipientLocale, tServer } from '#lib/server/i18nContext.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { buildFederationMediaProxyUrl } from './network';
import { enqueueFederationEvent } from './outbox';

/**
 * Vérifie si une conversation directe implique un participant distant (`isRemote = true`).
 */
export async function getRemoteDirectChatRecipient(
	chatId: string,
	senderId: string
): Promise<{ id: string; username: string; homeDomain: string } | null> {
	const chat = await db.query.chats.findFirst({
		where: eq(chats.id, chatId),
		columns: { type: true }
	});
	if (!chat || chat.type !== 'direct') return null;

	const [other] = await db
		.select({
			id: userTable.id,
			username: userTable.username,
			isRemote: userTable.isRemote,
			homeDomain: userTable.homeDomain
		})
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(and(eq(chatParticipants.chatId, chatId), ne(chatParticipants.userId, senderId)))
		.limit(1);

	if (!other || !other.isRemote || !other.homeDomain || !other.username) return null;

	return {
		id: other.id,
		username: other.username,
		homeDomain: other.homeDomain
	};
}

async function enqueueDirectMessageEvent(params: {
	chatId: string;
	senderId: string;
	eventType: 'DirectMessage' | 'DirectMessageUpdate' | 'DirectMessageDelete';
	extraPayload: Record<string, unknown>;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const remoteRecipient = await getRemoteDirectChatRecipient(params.chatId, params.senderId);
	if (!remoteRecipient) return false;

	const sender = await db.query.user.findFirst({
		where: eq(userTable.id, params.senderId),
		columns: { id: true, username: true, isRemote: true }
	});
	if (!sender || sender.isRemote || !sender.username) return false;

	const actorCard = await getLocalActorCard(sender.username);
	if (!actorCard) return false;

	const recipientUsername = remoteRecipient.username.includes('@')
		? remoteRecipient.username.split('@')[0]
		: remoteRecipient.username;

	await enqueueFederationEvent({
		targetDomain: remoteRecipient.homeDomain,
		eventType: params.eventType,
		payload: {
			actor: actorCard,
			recipientUsername,
			...params.extraPayload
		}
	});

	return true;
}

/**
 * Envoie un message direct texte, média ou chiffré E2EE vers l'instance distante du destinataire.
 */
export async function sendFederatedDirectMessage(params: {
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
}): Promise<boolean> {
	return enqueueDirectMessageEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'DirectMessage',
		extraPayload: {
			remoteMessageId: params.messageId,
			content: params.content,
			media: params.media
				? {
						url: params.media.url,
						type: params.media.type,
						name: params.media.name ?? null,
						size: params.media.size ?? null
					}
				: null,
			isEncrypted: Boolean(params.isEncrypted),
			createdAt: params.createdAt.toISOString()
		}
	});
}

/**
 * Propage la modification d'un message direct (`DirectMessageUpdate`) vers l'instance distante.
 */
export async function sendFederatedDirectMessageUpdate(params: {
	chatId: string;
	messageId: string;
	senderId: string;
	content: string;
}): Promise<boolean> {
	return enqueueDirectMessageEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'DirectMessageUpdate',
		extraPayload: {
			remoteMessageId: params.messageId,
			content: params.content
		}
	});
}

/**
 * Propage la suppression d'un message direct (`DirectMessageDelete`) vers l'instance distante.
 */
export async function sendFederatedDirectMessageDelete(params: {
	chatId: string;
	messageId: string;
	senderId: string;
}): Promise<boolean> {
	return enqueueDirectMessageEvent({
		chatId: params.chatId,
		senderId: params.senderId,
		eventType: 'DirectMessageDelete',
		extraPayload: {
			remoteMessageId: params.messageId
		}
	});
}

/**
 * Détermine si une demande de message entrante doit être placée en `pending`.
 * Pour les instances externes non amies (`!isFriendInstance`), la mise en demande de message
 * est toujours forcée (anti-spam), même si l'utilisateur n'a pas activé le filtrage local.
 */
export function shouldForceMessageRequest(params: {
	isFriendInstance: boolean;
	existingStatus?: string | null;
}): boolean {
	if (params.existingStatus === 'accepted') return false;
	return !params.isFriendInstance;
}

async function handleIncomingDirectMessage(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const recipientUsername =
		typeof payload.recipientUsername === 'string'
			? payload.recipientUsername.trim().toLowerCase()
			: '';
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';
	const isEncrypted = Boolean(payload.isEncrypted);

	const rawMedia =
		payload.media && typeof payload.media === 'object'
			? (payload.media as Record<string, unknown>)
			: null;
	const rawMediaUrl = typeof rawMedia?.url === 'string' ? rawMedia.url.trim() : '';
	const proxiedMediaUrl =
		!isEncrypted && rawMediaUrl
			? (buildFederationMediaProxyUrl(ctx.sourceDomain, rawMediaUrl) ?? null)
			: null;
	const mediaType =
		proxiedMediaUrl &&
		typeof rawMedia?.type === 'string' &&
		['image', 'video', 'file', 'audio'].includes(rawMedia.type)
			? rawMedia.type
			: proxiedMediaUrl
				? 'file'
				: null;
	const mediaName =
		proxiedMediaUrl && typeof rawMedia?.name === 'string' ? rawMedia.name.slice(0, 255) : null;
	const mediaSize =
		proxiedMediaUrl && typeof rawMedia?.size === 'number' && Number.isFinite(rawMedia.size)
			? Math.max(0, Math.round(rawMedia.size))
			: null;

	if (!actor || !recipientUsername || !remoteMessageId || (!content && !proxiedMediaUrl)) {
		throw new Error('Payload DirectMessage invalide.');
	}

	const localRecipient = await db.query.user.findFirst({
		where: and(
			sql`lower(${userTable.username}) = ${recipientUsername}`,
			eq(userTable.isRemote, false),
			eq(userTable.isBanned, false)
		),
		columns: { id: true, username: true, notificationSettings: true, locale: true }
	});
	if (!localRecipient || !localRecipient.username) {
		throw new Error('Destinataire introuvable.');
	}

	const remoteSender = await ensureRemoteUser(actor);
	if (await isBlockedBidirectional(remoteSender.id, localRecipient.id)) {
		return;
	}

	const chatId = await getOrCreateDirectChat(remoteSender.id, localRecipient.username, isEncrypted);

	// Vérifier le statut actuel du destinataire ; forcer 'pending' si instance externe non amie
	const [recipientPart] = await db
		.select({ status: chatParticipants.status, isMuted: chatParticipants.isMuted })
		.from(chatParticipants)
		.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, localRecipient.id)))
		.limit(1);

	if (recipientPart?.status === 'blocked' || recipientPart?.status === 'refused') {
		return;
	}

	if (
		shouldForceMessageRequest({
			isFriendInstance: ctx.isFriendInstance,
			existingStatus: recipientPart?.status
		})
	) {
		await db
			.update(chatParticipants)
			.set({ status: 'pending' })
			.where(
				and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, localRecipient.id))
			);
	}

	// Laisser PostgreSQL assigner `DEFAULT now()` (précision microseconde, après création éventuelle du salon)
	// afin que `messages.created_at` soit toujours strictement > `chat_participants.cleared_at` et `last_read_at`.
	const inserted = await db
		.insert(messages)
		.values({
			chatId,
			senderId: remoteSender.id,
			content: content.slice(0, 4000),
			mediaUrl: proxiedMediaUrl,
			mediaType,
			mediaName,
			mediaSize,
			remoteMessageId
		})
		.onConflictDoNothing()
		.returning();

	if (inserted.length === 0) return;

	const newMessage = inserted[0];

	// Réveiller la conversation
	await db
		.update(chatParticipants)
		.set({ isHidden: false })
		.where(eq(chatParticipants.chatId, chatId));

	// Notification temps réel SSE pour le destinataire local
	const messageWithSender = {
		...newMessage,
		sender: {
			name: remoteSender.name,
			username: remoteSender.username,
			image: remoteSender.image
		}
	};
	const ssePayload = JSON.stringify({ type: 'message', data: messageWithSender });
	const channel = `events_user_${localRecipient.id.replace(/-/g, '_')}`;
	await client.notify(channel, ssePayload);

	// Notification push si non muté
	if (!recipientPart?.isMuted) {
		const notifSettings = localRecipient.notificationSettings;
		if (notifSettings?.all !== false && notifSettings?.message !== false) {
			const instanceSettings = await getInstanceSettings().catch(() => null);
			const locale = resolveRecipientLocale(
				localRecipient.locale,
				instanceSettings?.generalSettings?.defaultLocale
			);
			const senderDisplayName = remoteSender.name || `@${remoteSender.username}`;
			const basePreview =
				content ||
				(mediaType === 'image'
					? tServer(locale, 'server.push.chatPhoto')
					: mediaType === 'video'
						? tServer(locale, 'server.push.chatVideo')
						: mediaType === 'audio'
							? tServer(locale, 'server.push.chatAudio')
							: mediaName
								? tServer(locale, 'server.push.chatFile', { name: mediaName })
								: tServer(locale, 'server.push.chatAttachment'));
			const preview = isEncrypted
				? tServer(locale, 'server.push.chatEncrypted')
				: basePreview.length > 100
					? `${basePreview.slice(0, 97)}...`
					: basePreview;
			void sendPushNotification(localRecipient.id, {
				title: senderDisplayName,
				body: preview,
				url: `/chat/${chatId}`
			}).catch(() => {});
		}
	}
}

async function handleIncomingDirectMessageUpdate(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';

	if (!actor || !remoteMessageId || !content) {
		throw new Error('Payload DirectMessageUpdate invalide.');
	}

	const remoteSender = await db.query.user.findFirst({
		where: and(
			eq(userTable.remoteActorId, actor.remoteActorId),
			eq(userTable.homeDomain, ctx.sourceDomain)
		),
		columns: { id: true, name: true, username: true, image: true }
	});
	if (!remoteSender) return;

	const existing = await db.query.messages.findFirst({
		where: and(
			eq(messages.senderId, remoteSender.id),
			eq(messages.remoteMessageId, remoteMessageId)
		)
	});
	if (!existing || existing.content === '[deleted]') return;

	const [updated] = await db
		.update(messages)
		.set({
			content: content.slice(0, 4000),
			updatedAt: new Date()
		})
		.where(eq(messages.id, existing.id))
		.returning();

	if (!updated) return;

	const messageWithSender = {
		...updated,
		sender: {
			name: remoteSender.name,
			username: remoteSender.username,
			image: remoteSender.image
		}
	};

	const participantsList = await db.query.chatParticipants.findMany({
		where: eq(chatParticipants.chatId, existing.chatId)
	});
	const ssePayload = JSON.stringify({ type: 'message_updated', data: messageWithSender });
	for (const p of participantsList) {
		if (p.userId === remoteSender.id) continue;
		const channel = `events_user_${p.userId.replace(/-/g, '_')}`;
		await client.notify(channel, ssePayload).catch(() => {});
	}
}

async function handleIncomingDirectMessageDelete(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actor = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';

	if (!actor || !remoteMessageId) {
		throw new Error('Payload DirectMessageDelete invalide.');
	}

	const remoteSender = await db.query.user.findFirst({
		where: and(
			eq(userTable.remoteActorId, actor.remoteActorId),
			eq(userTable.homeDomain, ctx.sourceDomain)
		),
		columns: { id: true, name: true, username: true, image: true }
	});
	if (!remoteSender) return;

	const existing = await db.query.messages.findFirst({
		where: and(
			eq(messages.senderId, remoteSender.id),
			eq(messages.remoteMessageId, remoteMessageId)
		)
	});
	if (!existing || existing.content === '[deleted]') return;

	const [updated] = await db
		.update(messages)
		.set({
			content: '[deleted]',
			mediaUrl: null,
			mediaType: null,
			mediaName: null,
			mediaSize: null,
			updatedAt: new Date()
		})
		.where(eq(messages.id, existing.id))
		.returning();

	if (!updated) return;

	const messageWithSender = {
		...updated,
		sender: {
			name: remoteSender.name,
			username: remoteSender.username,
			image: remoteSender.image
		}
	};

	const participantsList = await db.query.chatParticipants.findMany({
		where: eq(chatParticipants.chatId, existing.chatId)
	});
	const ssePayload = JSON.stringify({
		type: 'message_deleted',
		data: { messageId: existing.id, chatId: existing.chatId, message: messageWithSender }
	});
	for (const p of participantsList) {
		if (p.userId === remoteSender.id) continue;
		const channel = `events_user_${p.userId.replace(/-/g, '_')}`;
		await client.notify(channel, ssePayload).catch(() => {});
	}
}

/**
 * Enregistre les handlers inbox pour les événements fédérés de messagerie directe.
 */
export function registerFederationDmHandlers(): void {
	registerInboxHandler('DirectMessage', handleIncomingDirectMessage);
	registerInboxHandler('DirectMessageUpdate', handleIncomingDirectMessageUpdate);
	registerInboxHandler('DirectMessageDelete', handleIncomingDirectMessageDelete);
}
