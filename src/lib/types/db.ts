import type { InferSelectModel, InferInsertModel } from 'drizzle-orm';
import {
	user,
	posts,
	messages,
	chats,
	chatParticipants,
	inviteKeys,
	iconSets,
	emojiSets
} from '../server/db/schema';

export type User = InferSelectModel<typeof user>;
export type NewUser = InferInsertModel<typeof user>;

export type ConsentLevel = User['consentLevel'];

export type Post = InferSelectModel<typeof posts>;
export type NewPost = InferInsertModel<typeof posts>;

export type IconSet = InferSelectModel<typeof iconSets> & {
	isSaved?: boolean;
	isActive?: boolean;
	owner?: {
		id: string;
		username: string | null;
		name: string | null;
		image?: string | null;
	} | null;
};
export type NewIconSet = InferInsertModel<typeof iconSets>;

export type EmojiSet = InferSelectModel<typeof emojiSets> & {
	isSaved?: boolean;
	isActive?: boolean;
	owner?: {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
	} | null;
};
export type NewEmojiSet = InferInsertModel<typeof emojiSets>;
export type { EmojiItem } from '../server/db/schema/emojis';

export type Chat = InferSelectModel<typeof chats>;
export type NewChat = InferInsertModel<typeof chats>;

export type ChatParticipant = InferSelectModel<typeof chatParticipants>;

export type Message = InferSelectModel<typeof messages>;
export type NewMessage = InferInsertModel<typeof messages>;

export type InviteKey = InferSelectModel<typeof inviteKeys>;
