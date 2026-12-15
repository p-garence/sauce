import type { Message } from './db';

export interface MessageReactionUser {
	id: string;
	name: string | null;
	username: string | null;
	image?: string | null;
}

export interface MessageReactionGroup {
	emojiId: string;
	emojiName: string;
	emojiUrl: string;
	count: number;
	users: MessageReactionUser[];
	hasReacted: boolean;
}

export type ChatMessage = Message & {
	sender?: { name: string | null; username: string | null; image: string | null } | null;
	reactions?: MessageReactionGroup[];
};

export type ChatContact = {
	id: string;
	type: 'direct' | 'group';
	title: string;
	image: string | null;
	status: 'accepted' | 'pending' | 'refused' | 'blocked';
	lastMessageTime: number;
	lastMessageContent: string;
	isLastMessageFromMe: boolean;
	lastMessageSenderName: string | null;
	isUnread?: boolean;
	isMuted?: boolean;
	isEncrypted?: boolean;
};

// ==========================================
// TYPES TEMPS RÉEL (SSE & NOTIFICATIONS)
// ==========================================

export type NotificationActorData = {
	id: string;
	username: string;
	name?: string | null;
	image: string | null;
};

export type AppNotification = {
	id: string;
	type: 'follow' | 'like' | 'comment' | 'system' | 'message' | 'mention';
	isRead: boolean;
	createdAt: string;
	content?: string | null;
	actor?: NotificationActorData | null;
	entityId?: string | null;
	actionState?: 'pending' | 'accepted' | 'refused' | null;
};

export type NotificationPayload = {
	recipientId: string;
	actorId?: string | null;
	type: 'follow' | 'like' | 'comment' | 'system' | 'mention' | 'message';
	entityId?: string | null;
	content?: string | null;
	actionState?: 'pending' | 'accepted' | 'refused' | null;
};

export type MessageStreamEvent = {
	type: 'message';
	data: ChatMessage;
};

export type MessageUpdatedStreamEvent = {
	type: 'message_updated';
	data: ChatMessage;
};

export type MessageDeletedStreamEvent = {
	type: 'message_deleted';
	data: { messageId: string; chatId: string; message?: ChatMessage };
};

export type NotificationStreamEvent = {
	type: 'notification';
	data: AppNotification;
};

export type NotificationDeletedStreamEvent = {
	type: 'notification_deleted';
	data: { id: string };
};

export type ChatSeenStreamEvent = {
	type: 'chat_seen';
	data: { chatId: string; userId?: string };
};

export type MessageReactionStreamEvent = {
	type: 'message_reaction';
	data: {
		chatId: string;
		messageId: string;
		reactions: MessageReactionGroup[];
	};
};

export type UserBannedStreamEvent = {
	type: 'user_banned';
	data: { userId: string };
};

export type StreamEvent =
	| MessageStreamEvent
	| MessageUpdatedStreamEvent
	| MessageDeletedStreamEvent
	| MessageReactionStreamEvent
	| NotificationStreamEvent
	| ChatSeenStreamEvent
	| NotificationDeletedStreamEvent
	| UserBannedStreamEvent;
