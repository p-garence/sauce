/**
 * @module server/chat/queries
 * @description Requêtes de lecture et de statut de lecture pour les conversations, historiques et infos de chat.
 */

import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import {
	chats,
	chatParticipants,
	messages,
	notifications,
	instances
} from '#lib/server/db/schema/index.ts';
import { eq, and, desc, lt, gt, sql } from 'drizzle-orm';
import { formatMessageReactions } from './reactions';
import { getPairedDirectChatId } from './conversations';
import { computeRequestOriginPriority } from '#lib/server/federation/helpers.ts';
import { parseStoryReply } from '#lib/stories.ts';

/**
 * Récupère une tranche d'historique de messages antérieurs à `beforeDate` pour un participant.
 * Retourne `null` si l'utilisateur ne participe pas à la conversation.
 */
export async function getChatMessageHistory(params: {
	chatId: string;
	userId: string;
	beforeDate: Date;
	limit: number;
}) {
	const { chatId, userId, beforeDate, limit } = params;

	const participation = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, userId))
	});

	if (!participation) return null;

	const history = await db.query.messages.findMany({
		where: and(
			eq(messages.chatId, chatId),
			lt(messages.createdAt, beforeDate),
			gt(messages.createdAt, participation.clearedAt)
		),
		orderBy: [desc(messages.createdAt)],
		limit,
		with: {
			sender: { columns: { name: true, username: true, image: true } },
			reactions: {
				with: {
					user: { columns: { id: true, name: true, username: true, image: true } }
				}
			}
		}
	});

	history.reverse();
	const formattedHistory = history.map((m) => ({
		...m,
		reactions: formatMessageReactions(m.reactions || [], userId)
	}));

	return {
		messages: formattedHistory,
		hasMore: history.length === limit
	};
}

/**
 * Met à jour `lastReadAt` à l'instant courant pour un utilisateur dans une conversation.
 */
export async function markChatAsRead(chatId: string, userId: string): Promise<void> {
	await db
		.update(chatParticipants)
		.set({ lastReadAt: new Date() })
		.where(and(eq(chatParticipants.userId, userId), eq(chatParticipants.chatId, chatId)));
}

/**
 * Retourne les identifiants des conversations non lues (en respectant la règle de sourdine + mentions)
 * ainsi que la liste des conversations en sourdine de l'utilisateur.
 */
export async function getUnreadAndMutedChats(userId: string): Promise<{
	unreadChatIds: string[];
	mutedChatIds: string[];
}> {
	const unreadResult = await db.execute(sql`
		SELECT DISTINCT cp.chat_id
		FROM ${chatParticipants} cp
		INNER JOIN ${messages} m ON m.chat_id = cp.chat_id
		WHERE cp.user_id = ${userId}
			AND cp.is_hidden = false
			AND m.sender_id != ${userId}
			AND m.created_at > cp.last_read_at
			AND m.created_at > cp.cleared_at
			AND (
				cp.is_muted = false
				OR EXISTS (
					SELECT 1 FROM ${notifications} n
					WHERE n.recipient_id = ${userId}
						AND n.type = 'mention'
						AND n.entity_id = cp.chat_id
						AND n.created_at > cp.last_read_at
						AND n.is_read = false
				)
			)
	`);

	const mutedResult = await db.execute(sql`
		SELECT cp.chat_id
		FROM ${chatParticipants} cp
		WHERE cp.user_id = ${userId}
			AND cp.is_muted = true
	`);

	return {
		unreadChatIds: unreadResult.map((row) => String(row.chat_id)),
		mutedChatIds: mutedResult.map((row) => String(row.chat_id))
	};
}

/**
 * Charge la liste triée des conversations visibles d'un utilisateur pour la page `/chat`.
 */
export async function getUserChatList(currentUserId: string) {
	const myParticipations = await db.query.chatParticipants.findMany({
		where: and(eq(chatParticipants.userId, currentUserId), eq(chatParticipants.isHidden, false)),
		with: {
			chat: {
				with: {
					participants: { with: { user: true } },
					messages: {
						orderBy: (msgs, { desc }) => [desc(msgs.createdAt)],
						limit: 1,
						with: { sender: { columns: { name: true, username: true } } }
					}
				}
			}
		}
	});

	const contacts = myParticipations
		.filter((p) => {
			if (p.chat.type === 'direct' && p.chat.messages.length === 0) {
				if (!p.chat.isEncrypted || p.status === 'pending') {
					return false;
				}
			}
			return true;
		})
		.map((p) => {
			const chat = p.chat;
			const lastMessage = chat.messages[0];
			let title = chat.name;
			let image = null;

			if (chat.type === 'direct') {
				const other = chat.participants.find((cp) => cp.userId !== currentUserId)?.user;
				if (other) {
					title = other.name || other.username;
					image = other.image;
				}
			}

			const isCleared = lastMessage && lastMessage.createdAt <= p.clearedAt;
			const displayMessage = isCleared ? null : lastMessage;

			let lastMessageText = 'Nouvelle conversation';
			if (displayMessage) {
				if (displayMessage.content === '[deleted]') {
					lastMessageText = 'Message supprimé';
				} else {
					const parsed = parseStoryReply(displayMessage.content);
					if (parsed.story) {
						lastMessageText = `📷 Réponse à une story : ${parsed.text}`;
					} else if (displayMessage.mediaUrl) {
						if (displayMessage.mediaType === 'image') {
							lastMessageText = displayMessage.content
								? `📷 ${displayMessage.content}`
								: '📷 Photo';
						} else if (displayMessage.mediaType === 'video') {
							lastMessageText = displayMessage.content
								? `🎥 ${displayMessage.content}`
								: '🎥 Vidéo';
						} else if (displayMessage.mediaType === 'audio') {
							lastMessageText = displayMessage.content
								? `🎤 ${displayMessage.content}`
								: '🎤 Message vocal';
						} else {
							lastMessageText = displayMessage.content
								? `📎 ${displayMessage.content}`
								: `📎 ${displayMessage.mediaName || 'Fichier'}`;
						}
					} else {
						lastMessageText = displayMessage.content;
					}
				}
			}

			const otherDirectUser =
				chat.type === 'direct'
					? chat.participants.find((cp) => cp.userId !== currentUserId)?.user
					: null;

			return {
				id: chat.id,
				type: chat.type,
				title: title || 'Groupe',
				image,
				status: p.status,
				isMuted: p.isMuted,
				isEncrypted: Boolean(chat.isEncrypted),
				isRemote: Boolean(otherDirectUser?.isRemote),
				homeDomain: otherDirectUser?.homeDomain ?? null,
				lastMessageTime: displayMessage ? displayMessage.createdAt.getTime() : p.joinedAt.getTime(),
				lastMessageContent: lastMessageText,
				isLastMessageFromMe: displayMessage ? displayMessage.senderId === currentUserId : false,
				lastMessageSenderName:
					displayMessage && displayMessage.senderId !== currentUserId
						? displayMessage.sender?.name || displayMessage.sender?.username
						: null
			};
		});

	const friendDomains = new Set<string>();
	if (contacts.some((c) => c.status === 'pending' && c.isRemote && c.homeDomain)) {
		const friendRows = await db
			.select({ domain: instances.domain })
			.from(instances)
			.where(eq(instances.friendshipStatus, 'accepted'));
		for (const row of friendRows) {
			friendDomains.add(row.domain);
		}
	}

	contacts.sort((a, b) => {
		if (a.status === 'pending' && b.status === 'pending') {
			const prioA = computeRequestOriginPriority({
				isRemote: a.isRemote,
				isFriendInstance: Boolean(a.homeDomain && friendDomains.has(a.homeDomain))
			});
			const prioB = computeRequestOriginPriority({
				isRemote: b.isRemote,
				isFriendInstance: Boolean(b.homeDomain && friendDomains.has(b.homeDomain))
			});
			if (prioA !== prioB) return prioA - prioB;
		}
		return b.lastMessageTime - a.lastMessageTime;
	});

	return contacts;
}

/**
 * Charge l'ensemble des données d'une page de conversation `/chat/[chatId]`,
 * met à jour `lastReadAt` et marque les notifications liées comme lues.
 */
export async function getChatPageData(params: {
	chatId: string;
	currentUserId: string;
	currentUsername: string | null;
	perChat: number;
}) {
	const { chatId, currentUserId, currentUsername, perChat } = params;

	const participation = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, currentUserId)),
		with: {
			chat: {
				with: {
					participants: {
						with: {
							user: {
								columns: { id: true, name: true, username: true, image: true, isRemote: true }
							}
						}
					}
				}
			}
		}
	});

	if (!participation) throw error(403, 'Accès refusé ou conversation introuvable');

	const chat = participation.chat;

	const chatMessages = await db.query.messages.findMany({
		where: and(eq(messages.chatId, chatId), gt(messages.createdAt, participation.clearedAt)),
		orderBy: [desc(messages.createdAt)],
		limit: perChat,
		with: {
			sender: { columns: { name: true, username: true, image: true } },
			reactions: {
				with: {
					user: { columns: { id: true, name: true, username: true, image: true } }
				}
			}
		}
	});

	chatMessages.reverse();

	const formattedMessages = chatMessages.map((m) => ({
		...m,
		reactions: formatMessageReactions(m.reactions || [], currentUserId)
	}));

	await Promise.all([
		db
			.update(chatParticipants)
			.set({ lastReadAt: new Date() })
			.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, currentUserId))),
		db
			.update(notifications)
			.set({ isRead: true })
			.where(
				and(
					eq(notifications.recipientId, currentUserId),
					eq(notifications.entityId, chatId),
					eq(notifications.isRead, false)
				)
			)
	]);

	let title = chat.name;
	let image = null;
	let otherUserId = null;
	let otherUserStatus: string | null = null;
	let otherUserUsername: string | null = null;
	let isRemoteDirect = false;
	let pairedChatId: string | null = null;
	const isEncrypted = Boolean(chat.isEncrypted);

	if (chat.type === 'direct') {
		const other = chat.participants.find((p) => p.userId !== currentUserId);
		if (other) {
			title = other.user.name || other.user.username;
			image = other.user.image;
			otherUserId = other.user.id;
			otherUserStatus = other.status;
			otherUserUsername = other.user.username;
			isRemoteDirect = Boolean(other.user.isRemote);
			pairedChatId = await getPairedDirectChatId(currentUserId, otherUserId, !isEncrypted);
		}
	}

	return {
		chatId,
		type: chat.type,
		isEncrypted,
		isRemoteDirect,
		pairedChatId,
		title: title || 'Groupe',
		description: chat.type === 'group' ? chat.description : null,
		image,
		messages: formattedMessages,
		currentUserId,
		hasMore: chatMessages.length === perChat,
		otherUserId,
		adminOnlyMessaging: chat.adminOnlyMessaging,
		isAdmin: participation.isAdmin,
		isMuted: participation.isMuted,
		myStatus: participation.status,
		otherUserStatus,
		otherUserUsername,
		currentUsername
	};
}

/**
 * Charge les informations détaillées d'une conversation pour la page `/chat/[chatId]/infos`.
 */
export async function getChatInfosData(chatId: string, currentUserId: string) {
	const chatInfo = await db.query.chats.findFirst({
		where: eq(chats.id, chatId),
		with: {
			participants: {
				with: {
					user: {
						columns: {
							id: true,
							name: true,
							username: true,
							image: true,
							bio: true,
							profileVisibility: true
						}
					}
				}
			}
		}
	});

	if (!chatInfo) throw error(404, 'Conversation introuvable');

	const currentParticipant = chatInfo.participants.find((p) => p.userId === currentUserId);
	if (!currentParticipant) throw error(403, 'Accès refusé');

	const adminsCount = chatInfo.participants.filter((p) => p.isAdmin).length;
	const isEncrypted = Boolean(chatInfo.isEncrypted);

	let otherUser: {
		id: string;
		name: string | null;
		username: string;
		image: string | null;
		bio: string | null;
	} | null = null;

	if (chatInfo.type === 'direct') {
		const otherParticipant = chatInfo.participants.find((p) => p.userId !== currentUserId);
		if (otherParticipant?.user) {
			const u = otherParticipant.user;
			const canSeeBio = u.profileVisibility?.bio !== false;
			otherUser = {
				id: u.id,
				name: u.name,
				username: u.username || '',
				image: u.image,
				bio: canSeeBio ? u.bio : null
			};
		}
	}

	const amIBlocked =
		currentParticipant.status === 'blocked' || currentParticipant.status === 'refused';

	return {
		chat: {
			...chatInfo,
			isEncrypted
		},
		participants: chatInfo.participants,
		otherUser,
		amIBlocked,
		isAdmin: currentParticipant.isAdmin,
		isOnlyAdmin: currentParticipant.isAdmin && adminsCount === 1,
		isMuted: currentParticipant.isMuted,
		currentUserId
	};
}
