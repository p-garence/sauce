/**
 * @module server/federation/groupChatInbound
 * @description Réception Inbox, relais et application locale des événements de messagerie de groupe fédérée.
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
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { resolveRecipientLocale, tServer } from '#lib/server/i18nContext.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard,
	resolveRemoteActorByHandle
} from './actorResolver';
import { shouldForceMessageRequest } from './dm';
import { getLocalInstanceDomain } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { buildFederationMediaProxyUrl, normalizeInstanceDomain } from './network';
import { enqueueFederationEvent } from './outbox';
import type { RemoteActorCard } from './types';
import {
	broadcastGroupChatSync,
	getRemoteParticipantDomains,
	isRemotelyHostedGroupChat,
	type GroupMessageEventType
} from './groupChatOutbound';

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
			notificationSettings: userTable.notificationSettings,
			locale: userTable.locale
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

	const instanceSettingsForPush = await getInstanceSettings().catch(() => null);
	for (const p of localParticipants) {
		await client.notify(`events_user_${p.userId.replace(/-/g, '_')}`, ssePayload).catch(() => {});
		if (!p.isMuted && p.userId !== resolvedSender.userId) {
			const notifSettings = p.notificationSettings;
			if (notifSettings?.all !== false && notifSettings?.message !== false) {
				const locale = resolveRecipientLocale(
					p.locale,
					instanceSettingsForPush?.generalSettings?.defaultLocale
				);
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
				const preview =
					isEncrypted || targetChat.isEncrypted
						? tServer(locale, 'server.push.chatEncrypted')
						: basePreview.length > 100
							? `${basePreview.slice(0, 97)}...`
							: basePreview;
				void sendPushNotification(p.userId, {
					title: `${targetChat.name || tServer(locale, 'server.push.chatGroupFallback')} · ${resolvedSender.name || `@${resolvedSender.username}`}`,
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
