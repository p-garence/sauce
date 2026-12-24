/**
 * @module server/federation/groupChat
 * @description Messagerie de groupe inter-instances (modèle « instance hôte » avec support des admins distants,
 * médias proxifiés et E2EE).
 */

import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, client } from '#lib/server/db/index.ts';
import {
	chats,
	chatParticipants,
	follows,
	messages,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { sendPushNotification } from '#lib/server/push.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard,
	resolveRemoteActorByHandle
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { shouldForceMessageRequest } from './dm';
import { getLocalInstanceDomain } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { buildFederationMediaProxyUrl, normalizeInstanceDomain } from './network';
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

type GroupMessageEventType =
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

async function getRemoteParticipantDomains(chatId: string): Promise<string[]> {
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

async function resolveActorToLocalUserId(
	rawActor: unknown,
	expectedDomain?: string
): Promise<{
	userId: string;
	isLocal: boolean;
	card: RemoteActorCard;
	name: string | null;
	username: string | null;
	image: string | null;
} | null> {
	if (!rawActor || typeof rawActor !== 'object') return null;
	const obj = rawActor as Record<string, unknown>;
	const rawDomain =
		typeof obj.homeDomain === 'string'
			? normalizeInstanceDomain(obj.homeDomain)
			: typeof obj.domain === 'string'
				? normalizeInstanceDomain(obj.domain)
				: '';
	if (!rawDomain) return null;

	const localDomain = getLocalInstanceDomain().toLowerCase();
	if (rawDomain === localDomain) {
		const rawUsername = typeof obj.username === 'string' ? obj.username.trim().toLowerCase() : '';
		if (!rawUsername) return null;
		const localUser = await db.query.user.findFirst({
			where: and(
				sql`lower(${userTable.username}) = ${rawUsername}`,
				eq(userTable.isRemote, false),
				eq(userTable.isBanned, false)
			),
			columns: { id: true, username: true, name: true, image: true }
		});
		if (!localUser || !localUser.username) return null;
		const card = await getLocalActorCard(localUser.username);
		if (!card) return null;
		return {
			userId: localUser.id,
			isLocal: true,
			card,
			name: localUser.name,
			username: localUser.username,
			image: localUser.image
		};
	}

	const domainToCheck = expectedDomain ?? rawDomain;
	const card = parseAndValidateRemoteActorCard(rawActor, domainToCheck);
	if (!card) return null;
	const remoteUser = await ensureRemoteUser(card);
	return {
		userId: remoteUser.id,
		isLocal: false,
		card,
		name: remoteUser.name,
		username: remoteUser.username,
		image: remoteUser.image
	};
}

async function resolveIncomingGroupChatTarget(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<{
	targetChat: typeof chats.$inferSelect;
	actingAsHost: boolean;
	resolvedSender: NonNullable<Awaited<ReturnType<typeof resolveActorToLocalUserId>>>;
} | null> {
	const remoteChatId = typeof payload.remoteChatId === 'string' ? payload.remoteChatId.trim() : '';
	if (!remoteChatId) return null;

	const localDomain = getLocalInstanceDomain().toLowerCase();
	const payloadHostDomain =
		typeof payload.hostDomain === 'string' ? normalizeInstanceDomain(payload.hostDomain) : '';
	const isLocalHost =
		(!payloadHostDomain || payloadHostDomain === localDomain) && isValidUuid(remoteChatId);

	let targetChat: typeof chats.$inferSelect | undefined;
	if (isLocalHost) {
		const candidate = await db.query.chats.findFirst({ where: eq(chats.id, remoteChatId) });
		if (candidate && candidate.type === 'group' && !isRemotelyHostedGroupChat(candidate)) {
			targetChat = candidate;
		}
	}
	if (!targetChat) {
		targetChat = await db.query.chats.findFirst({
			where: and(eq(chats.hostDomain, ctx.sourceDomain), eq(chats.remoteChatId, remoteChatId))
		});
	}
	if (!targetChat) return null;

	const actingAsHost = !isRemotelyHostedGroupChat(targetChat);
	const resolvedSender = await resolveActorToLocalUserId(
		payload.actor,
		actingAsHost ? ctx.sourceDomain : undefined
	);
	if (!resolvedSender || (!actingAsHost && resolvedSender.isLocal)) return null;

	return { targetChat, actingAsHost, resolvedSender };
}

async function relayGroupChatEventToOtherDomains(params: {
	chatId: string;
	excludeDomain: string;
	eventType: GroupMessageEventType;
	payload: Record<string, unknown>;
}): Promise<void> {
	const otherDomains = (await getRemoteParticipantDomains(params.chatId)).filter(
		(d) => d.toLowerCase() !== params.excludeDomain.toLowerCase()
	);
	if (otherDomains.length === 0) return;

	await Promise.all(
		otherDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: params.eventType,
				payload: params.payload
			})
		)
	);
}

async function notifyLocalGroupParticipants(chatId: string, ssePayload: string): Promise<void> {
	const localParticipants = await db
		.select({ userId: chatParticipants.userId })
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(and(eq(chatParticipants.chatId, chatId), eq(userTable.isRemote, false)));

	for (const p of localParticipants) {
		await client.notify(`events_user_${p.userId.replace(/-/g, '_')}`, ssePayload).catch(() => {});
	}
}

async function resolveHandleOnHost(handle: string): Promise<{
	id: string;
	isRemote: boolean;
	homeDomain: string | null;
} | null> {
	const cleaned = handle.trim().replace(/^@/, '').toLowerCase();
	if (!cleaned) return null;
	const localDomain = getLocalInstanceDomain().toLowerCase();

	if (!cleaned.includes('@') || cleaned.endsWith(`@${localDomain}`)) {
		const localUsername = cleaned.split('@')[0];
		const localUser = await db.query.user.findFirst({
			where: and(
				sql`lower(${userTable.username}) = ${localUsername}`,
				eq(userTable.isRemote, false),
				eq(userTable.isBanned, false)
			),
			columns: { id: true, isRemote: true, homeDomain: true }
		});
		return localUser ?? null;
	}

	const existingRemote = await db.query.user.findFirst({
		where: and(sql`lower(${userTable.username}) = ${cleaned}`, eq(userTable.isRemote, true)),
		columns: { id: true, isRemote: true, homeDomain: true }
	});
	if (existingRemote) return existingRemote;

	const resolved = await resolveRemoteActorByHandle(cleaned).catch(() => null);
	if (!resolved) return null;
	return {
		id: resolved.id,
		isRemote: true,
		homeDomain: resolved.homeDomain
	};
}

async function computeInitialLocalParticipantStatus(params: {
	localUserId: string;
	adminUserIds: string[];
	isFriendInstance: boolean;
}): Promise<'accepted' | 'pending'> {
	if (
		shouldForceMessageRequest({
			isFriendInstance: params.isFriendInstance,
			existingStatus: null
		})
	) {
		return 'pending';
	}

	const localUser = await db.query.user.findFirst({
		where: eq(userTable.id, params.localUserId),
		columns: { profileVisibility: true }
	});
	if (!localUser?.profileVisibility?.requireMessageApproval) {
		return 'accepted';
	}

	if (params.adminUserIds.length === 0) return 'pending';
	const [followsAnAdmin] = await db
		.select({ followingId: follows.followingId })
		.from(follows)
		.where(
			and(
				eq(follows.followerId, params.localUserId),
				inArray(follows.followingId, params.adminUserIds),
				eq(follows.status, 'accepted')
			)
		)
		.limit(1);

	return followsAnAdmin ? 'accepted' : 'pending';
}

async function handleIncomingGroupChatSync(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const hostDomain =
		typeof payload.hostDomain === 'string' ? normalizeInstanceDomain(payload.hostDomain) : '';
	const remoteChatId = typeof payload.remoteChatId === 'string' ? payload.remoteChatId.trim() : '';
	if (!hostDomain || hostDomain !== ctx.sourceDomain || !remoteChatId) {
		throw new Error('Payload GroupChatSync invalide (hostDomain ou remoteChatId).');
	}

	const rawParticipants = Array.isArray(payload.participants) ? payload.participants : [];
	const resolvedParticipants: Array<{ userId: string; isLocal: boolean; isAdmin: boolean }> = [];
	const seenUserIds = new Set<string>();

	for (const entry of rawParticipants) {
		if (!entry || typeof entry !== 'object') continue;
		const rec = entry as Record<string, unknown>;
		const resolved = await resolveActorToLocalUserId(rec.actor);
		if (!resolved || seenUserIds.has(resolved.userId)) continue;
		seenUserIds.add(resolved.userId);
		resolvedParticipants.push({
			userId: resolved.userId,
			isLocal: resolved.isLocal,
			isAdmin: Boolean(rec.isAdmin)
		});
	}

	const existingChat = await db.query.chats.findFirst({
		where: and(eq(chats.hostDomain, ctx.sourceDomain), eq(chats.remoteChatId, remoteChatId))
	});

	const hasLocalParticipant = resolvedParticipants.some((p) => p.isLocal);
	if (!hasLocalParticipant) {
		if (existingChat) {
			await db.delete(chats).where(eq(chats.id, existingChat.id));
		}
		return;
	}

	const name =
		typeof payload.name === 'string' && payload.name.trim()
			? payload.name.trim().slice(0, 255)
			: 'Groupe';
	const description =
		typeof payload.description === 'string' ? payload.description.slice(0, 1000) : null;
	const adminOnlyMessaging = Boolean(payload.adminOnlyMessaging);
	const isEncrypted = Boolean(payload.isEncrypted);

	let localChatId: string;
	if (existingChat) {
		localChatId = existingChat.id;
		await db
			.update(chats)
			.set({ name, description, adminOnlyMessaging, isEncrypted })
			.where(eq(chats.id, existingChat.id));
	} else {
		const [created] = await db
			.insert(chats)
			.values({
				type: 'group',
				name,
				description,
				adminOnlyMessaging,
				isEncrypted,
				hostDomain: ctx.sourceDomain,
				remoteChatId
			})
			.returning({ id: chats.id });
		localChatId = created.id;
	}

	const existingParts = await db
		.select({ userId: chatParticipants.userId, status: chatParticipants.status })
		.from(chatParticipants)
		.where(eq(chatParticipants.chatId, localChatId));
	const existingMap = new Map(existingParts.map((p) => [p.userId, p.status]));
	const nextUserIds = new Set(resolvedParticipants.map((p) => p.userId));
	const adminUserIds = resolvedParticipants.filter((p) => p.isAdmin).map((p) => p.userId);

	const removedIds = existingParts.map((p) => p.userId).filter((id) => !nextUserIds.has(id));
	if (removedIds.length > 0) {
		await db
			.delete(chatParticipants)
			.where(
				and(eq(chatParticipants.chatId, localChatId), inArray(chatParticipants.userId, removedIds))
			);
	}

	for (const p of resolvedParticipants) {
		if (existingMap.has(p.userId)) {
			await db
				.update(chatParticipants)
				.set({ isAdmin: p.isAdmin })
				.where(
					and(eq(chatParticipants.chatId, localChatId), eq(chatParticipants.userId, p.userId))
				);
		} else {
			const initialStatus = p.isLocal
				? await computeInitialLocalParticipantStatus({
						localUserId: p.userId,
						adminUserIds,
						isFriendInstance: ctx.isFriendInstance
					})
				: 'accepted';
			await db
				.insert(chatParticipants)
				.values({
					chatId: localChatId,
					userId: p.userId,
					isAdmin: p.isAdmin,
					status: initialStatus
				})
				.onConflictDoNothing();
		}
	}
}

async function handleIncomingGroupChatMessage(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';
	const isEncrypted = Boolean(payload.isEncrypted);
	if (!remoteMessageId) throw new Error('remoteMessageId manquant dans GroupChatMessage.');

	const target = await resolveIncomingGroupChatTarget(payload, ctx);
	if (!target) return;
	const { targetChat, actingAsHost, resolvedSender } = target;

	const senderPart = await db.query.chatParticipants.findFirst({
		where: and(
			eq(chatParticipants.chatId, targetChat.id),
			eq(chatParticipants.userId, resolvedSender.userId)
		)
	});
	if (!senderPart) {
		throw new Error("L'expéditeur ne fait pas partie de ce groupe.");
	}
	if (targetChat.adminOnlyMessaging && !senderPart.isAdmin) {
		throw new Error('Seuls les administrateurs peuvent écrire dans ce groupe.');
	}

	const localDomain = getLocalInstanceDomain().toLowerCase();
	const rawMedia =
		payload.media && typeof payload.media === 'object'
			? (payload.media as Record<string, unknown>)
			: null;
	const rawMediaUrl = typeof rawMedia?.url === 'string' ? rawMedia.url.trim() : '';
	const mediaOriginDomain =
		typeof rawMedia?.sourceDomain === 'string' && rawMedia.sourceDomain.trim()
			? normalizeInstanceDomain(rawMedia.sourceDomain)
			: resolvedSender.card.homeDomain;
	const proxiedMediaUrl =
		!targetChat.isEncrypted && rawMediaUrl
			? mediaOriginDomain === localDomain
				? rawMediaUrl
				: (buildFederationMediaProxyUrl(mediaOriginDomain, rawMediaUrl) ?? null)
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

	if (!content && !proxiedMediaUrl) {
		throw new Error('GroupChatMessage vide (ni texte ni média).');
	}

	const inserted = await db
		.insert(messages)
		.values({
			chatId: targetChat.id,
			senderId: resolvedSender.userId,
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

	await db
		.update(chatParticipants)
		.set({ isHidden: false })
		.where(eq(chatParticipants.chatId, targetChat.id));

	const localParticipants = await db
		.select({
			userId: chatParticipants.userId,
			isMuted: chatParticipants.isMuted,
			notificationSettings: userTable.notificationSettings
		})
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(and(eq(chatParticipants.chatId, targetChat.id), eq(userTable.isRemote, false)));

	const ssePayload = JSON.stringify({
		type: 'message',
		data: {
			...newMessage,
			sender: {
				name: resolvedSender.name,
				username: resolvedSender.username,
				image: resolvedSender.image
			}
		}
	});

	for (const p of localParticipants) {
		await client.notify(`events_user_${p.userId.replace(/-/g, '_')}`, ssePayload).catch(() => {});
		if (!p.isMuted && p.userId !== resolvedSender.userId) {
			const notifSettings = p.notificationSettings;
			if (notifSettings?.all !== false && notifSettings?.message !== false) {
				const basePreview =
					content ||
					(mediaType === 'image'
						? 'Photo'
						: mediaType === 'video'
							? 'Vidéo'
							: mediaType === 'audio'
								? 'Message vocal'
								: mediaName
									? `Fichier : ${mediaName}`
									: 'Pièce jointe');
				const preview =
					isEncrypted || targetChat.isEncrypted
						? 'Nouveau message chiffré'
						: basePreview.length > 100
							? `${basePreview.slice(0, 97)}...`
							: basePreview;
				void sendPushNotification(p.userId, {
					title: `${targetChat.name || 'Groupe'} · ${resolvedSender.name || `@${resolvedSender.username}`}`,
					body: preview,
					url: `/chat/${targetChat.id}`,
					tag: `chat-${targetChat.id}`,
					data: { entityId: targetChat.id, type: 'message' }
				}).catch(() => {});
			}
		}
	}

	if (actingAsHost) {
		await relayGroupChatEventToOtherDomains({
			chatId: targetChat.id,
			excludeDomain: ctx.sourceDomain,
			eventType: 'GroupChatMessage',
			payload: {
				actor: resolvedSender.card,
				hostDomain: localDomain,
				remoteChatId: targetChat.id,
				remoteMessageId,
				content,
				media: rawMedia
					? {
							url: rawMediaUrl,
							type: mediaType,
							name: mediaName,
							size: mediaSize,
							sourceDomain: mediaOriginDomain
						}
					: null,
				isEncrypted: Boolean(targetChat.isEncrypted),
				createdAt: newMessage.createdAt.toISOString()
			}
		});
	}
}

async function handleIncomingGroupChatMessageUpdate(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';
	const content = typeof payload.content === 'string' ? payload.content.trim() : '';
	if (!remoteMessageId || !content) return;

	const target = await resolveIncomingGroupChatTarget(payload, ctx);
	if (!target) return;
	const { targetChat, actingAsHost, resolvedSender } = target;

	const [updated] = await db
		.update(messages)
		.set({ content: content.slice(0, 4000), updatedAt: new Date() })
		.where(
			and(
				eq(messages.chatId, targetChat.id),
				eq(messages.remoteMessageId, remoteMessageId),
				eq(messages.senderId, resolvedSender.userId)
			)
		)
		.returning();

	if (!updated) return;

	await notifyLocalGroupParticipants(
		targetChat.id,
		JSON.stringify({
			type: 'message_updated',
			data: {
				...updated,
				sender: {
					name: resolvedSender.name,
					username: resolvedSender.username,
					image: resolvedSender.image
				}
			}
		})
	);

	if (actingAsHost) {
		await relayGroupChatEventToOtherDomains({
			chatId: targetChat.id,
			excludeDomain: ctx.sourceDomain,
			eventType: 'GroupChatMessageUpdate',
			payload: {
				actor: resolvedSender.card,
				hostDomain: getLocalInstanceDomain().toLowerCase(),
				remoteChatId: targetChat.id,
				remoteMessageId,
				content
			}
		});
	}
}

async function handleIncomingGroupChatMessageDelete(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteMessageId =
		typeof payload.remoteMessageId === 'string' ? payload.remoteMessageId.trim() : '';
	if (!remoteMessageId) return;

	const target = await resolveIncomingGroupChatTarget(payload, ctx);
	if (!target) return;
	const { targetChat, actingAsHost, resolvedSender } = target;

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
		.where(
			and(
				eq(messages.chatId, targetChat.id),
				eq(messages.remoteMessageId, remoteMessageId),
				eq(messages.senderId, resolvedSender.userId)
			)
		)
		.returning();

	if (!updated) return;

	await notifyLocalGroupParticipants(
		targetChat.id,
		JSON.stringify({
			type: 'message_deleted',
			data: {
				messageId: updated.id,
				chatId: targetChat.id,
				message: {
					...updated,
					sender: {
						name: resolvedSender.name,
						username: resolvedSender.username,
						image: resolvedSender.image
					}
				}
			}
		})
	);

	if (actingAsHost) {
		await relayGroupChatEventToOtherDomains({
			chatId: targetChat.id,
			excludeDomain: ctx.sourceDomain,
			eventType: 'GroupChatMessageDelete',
			payload: {
				actor: resolvedSender.card,
				hostDomain: getLocalInstanceDomain().toLowerCase(),
				remoteChatId: targetChat.id,
				remoteMessageId
			}
		});
	}
}

async function handleIncomingGroupChatLeave(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteChatId = typeof payload.remoteChatId === 'string' ? payload.remoteChatId.trim() : '';
	if (!remoteChatId || !isValidUuid(remoteChatId)) return;

	const chat = await db.query.chats.findFirst({ where: eq(chats.id, remoteChatId) });
	if (!chat || chat.type !== 'group' || isRemotelyHostedGroupChat(chat)) return;

	const actorCard = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	if (!actorCard) throw new Error('Auteur GroupChatLeave invalide.');

	const remoteUser = await ensureRemoteUser(actorCard);
	await db
		.delete(chatParticipants)
		.where(and(eq(chatParticipants.chatId, chat.id), eq(chatParticipants.userId, remoteUser.id)));

	await broadcastGroupChatSync(chat.id, [ctx.sourceDomain]);
}

async function handleIncomingGroupChatAdminAction(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteChatId = typeof payload.remoteChatId === 'string' ? payload.remoteChatId.trim() : '';
	if (!remoteChatId || !isValidUuid(remoteChatId)) {
		throw new Error('remoteChatId invalide dans GroupChatAdminAction.');
	}

	const chat = await db.query.chats.findFirst({ where: eq(chats.id, remoteChatId) });
	if (!chat || chat.type !== 'group' || isRemotelyHostedGroupChat(chat)) {
		return;
	}

	const actorCard = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	if (!actorCard) throw new Error('Auteur GroupChatAdminAction invalide.');

	const remoteAdmin = await ensureRemoteUser(actorCard);
	const adminPart = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chat.id), eq(chatParticipants.userId, remoteAdmin.id))
	});
	if (!adminPart?.isAdmin) {
		throw new Error("L'utilisateur distant n'est pas administrateur de ce groupe.");
	}

	const rawAction =
		payload.action && typeof payload.action === 'object'
			? (payload.action as Record<string, unknown>)
			: null;
	if (!rawAction || typeof rawAction.type !== 'string') {
		throw new Error('Action GroupChatAdminAction invalide.');
	}

	const extraDomains: string[] = [];

	if (rawAction.type === 'updateInfo') {
		const name =
			typeof rawAction.name === 'string' && rawAction.name.trim()
				? rawAction.name.trim().slice(0, 255)
				: chat.name || 'Groupe';
		const description =
			typeof rawAction.description === 'string' ? rawAction.description.slice(0, 1000) : null;
		const adminOnlyMessaging = Boolean(rawAction.adminOnlyMessaging);
		await db
			.update(chats)
			.set({ name, description, adminOnlyMessaging })
			.where(eq(chats.id, chat.id));
	} else if (rawAction.type === 'addMember') {
		const targetHandle = typeof rawAction.targetHandle === 'string' ? rawAction.targetHandle : '';
		const target = await resolveHandleOnHost(targetHandle);
		if (!target) throw new Error('Utilisateur cible introuvable.');
		await db
			.insert(chatParticipants)
			.values({
				chatId: chat.id,
				userId: target.id,
				isAdmin: Boolean(rawAction.makeAdmin),
				status: 'accepted'
			})
			.onConflictDoNothing();
	} else if (rawAction.type === 'toggleAdmin') {
		const targetHandle = typeof rawAction.targetHandle === 'string' ? rawAction.targetHandle : '';
		const target = await resolveHandleOnHost(targetHandle);
		if (!target) throw new Error('Utilisateur cible introuvable.');
		const promote = Boolean(rawAction.promote);
		if (!promote && target.id === remoteAdmin.id) {
			const admins = await db.query.chatParticipants.findMany({
				where: and(eq(chatParticipants.chatId, chat.id), eq(chatParticipants.isAdmin, true))
			});
			if (admins.length <= 1) return;
		}
		await db
			.update(chatParticipants)
			.set({ isAdmin: promote })
			.where(and(eq(chatParticipants.chatId, chat.id), eq(chatParticipants.userId, target.id)));
	} else if (rawAction.type === 'removeMember') {
		const targetHandle = typeof rawAction.targetHandle === 'string' ? rawAction.targetHandle : '';
		const target = await resolveHandleOnHost(targetHandle);
		if (!target || target.id === remoteAdmin.id) return;
		if (target.isRemote && target.homeDomain) {
			extraDomains.push(target.homeDomain);
		}
		await db
			.delete(chatParticipants)
			.where(and(eq(chatParticipants.chatId, chat.id), eq(chatParticipants.userId, target.id)));
	} else {
		throw new Error(`Type d'action admin inconnu : ${rawAction.type}`);
	}

	await broadcastGroupChatSync(chat.id, extraDomains);
}

/**
 * Enregistre les handlers inbox pour les chats de groupe inter-instances.
 */
export function registerFederationGroupChatHandlers(): void {
	registerInboxHandler('GroupChatSync', handleIncomingGroupChatSync);
	registerInboxHandler('GroupChatMessage', handleIncomingGroupChatMessage);
	registerInboxHandler('GroupChatMessageUpdate', handleIncomingGroupChatMessageUpdate);
	registerInboxHandler('GroupChatMessageDelete', handleIncomingGroupChatMessageDelete);
	registerInboxHandler('GroupChatLeave', handleIncomingGroupChatLeave);
	registerInboxHandler('GroupChatAdminAction', handleIncomingGroupChatAdminAction);
}
