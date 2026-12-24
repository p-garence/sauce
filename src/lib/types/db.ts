import type { InferSelectModel, InferInsertModel } from 'drizzle-orm';
import type { EmojiPackItem } from '#lib/assets/types.ts';
import { user, posts, messages, chats, chatParticipants, inviteKeys } from '../server/db/schema';

export type User = InferSelectModel<typeof user>;
export type NewUser = InferInsertModel<typeof user>;

export type ConsentLevel = User['consentLevel'];

export type Post = InferSelectModel<typeof posts>;
export type NewPost = InferInsertModel<typeof posts>;

export type EmojiItem = EmojiPackItem;

export type IconSet = {
	id: string;
	ownerId: string;
	name: string;
	description: string | null;
	icons: Record<string, string>;
	fallback: string;
	isPublished: boolean;
	isDeletedByOwner: boolean;
	isInstanceDefault: boolean;
	createdAt: Date;
	updatedAt: Date;
	isSaved?: boolean;
	isActive?: boolean;
	owner?: {
		id: string;
		username: string | null;
		name: string | null;
		image?: string | null;
	} | null;
};

export type EmojiSet = {
	id: string;
	ownerId: string;
	name: string;
	description: string | null;
	emojis: EmojiItem[];
	favoriteEmojiIds: string[];
	isPublished: boolean;
	isDeletedByOwner: boolean;
	isInstanceDefault: boolean;
	createdAt: Date;
	updatedAt: Date;
	isSaved?: boolean;
	isActive?: boolean;
	owner?: {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
	} | null;
};

export type Chat = InferSelectModel<typeof chats>;
export type NewChat = InferInsertModel<typeof chats>;

export type ChatParticipant = InferSelectModel<typeof chatParticipants>;

export type Message = InferSelectModel<typeof messages>;
export type NewMessage = InferInsertModel<typeof messages>;

export type InviteKey = InferSelectModel<typeof inviteKeys>;
