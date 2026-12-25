/**
 * @module components/chat/chatRoomHelpers
 * @description Helpers purs de la salle de chat (prévisualisation de story, réactions optimistes, suppression locale).
 */

import type {
	ChatMessage,
	EmojiItem,
	MessageReactionGroup,
	StoryBundle
} from '#lib/types/index.ts';
import type { StoryReplyData } from '#lib/stories.ts';

export function buildPreviewStoryBundle(
	storyData: StoryReplyData,
	fallbackAuthor: { username?: string | null; title?: string | null; image?: string | null }
): StoryBundle[] {
	return [
		{
			author: {
				id: storyData.authorId || '',
				username: storyData.authorUsername || fallbackAuthor.username || '',
				name: fallbackAuthor.title || '',
				image: fallbackAuthor.image || null
			},
			stories: [
				{
					id: storyData.id,
					authorId: storyData.authorId || '',
					mediaUrl: storyData.mediaUrl,
					mediaType: storyData.mediaType,
					caption: storyData.caption || null,
					visibility: 'public',
					groupId: null,
					viewsCount: 0,
					likesCount: 0,
					expiresAt: new Date(Date.now() + 86400000).toISOString(),
					createdAt: new Date().toISOString(),
					isViewed: true,
					isLiked: false
				}
			],
			hasUnviewed: false,
			hasGroupStory: false,
			latestCreatedAt: new Date().toISOString()
		}
	];
}

export function buildDeletedMessageOverride(
	updatedAt?: Date | string | null
): Partial<ChatMessage> {
	return {
		content: '[deleted]',
		mediaUrl: null,
		mediaType: null,
		mediaName: null,
		mediaSize: null,
		updatedAt: updatedAt ? new Date(updatedAt) : new Date()
	};
}

export function localizeMessageReactions(
	reactions: MessageReactionGroup[],
	currentUserId: string
): MessageReactionGroup[] {
	return reactions.map((r) => ({
		...r,
		hasReacted: r.users.some((u) => u.id === currentUserId)
	}));
}

export function applyOptimisticReactionToggle(
	currentReactions: MessageReactionGroup[],
	emoji: EmojiItem,
	currentUser: {
		id: string;
		name?: string | null;
		username?: string | null;
		image?: string | null;
	}
): MessageReactionGroup[] {
	const existingGroupIndex = currentReactions.findIndex((r) => r.emojiId === emoji.id);
	const updatedReactions = [...currentReactions];

	if (existingGroupIndex !== -1) {
		const group = { ...updatedReactions[existingGroupIndex] };
		if (group.hasReacted) {
			const newUsers = group.users.filter((u) => u.id !== currentUser.id);
			if (newUsers.length === 0) {
				updatedReactions.splice(existingGroupIndex, 1);
			} else {
				group.users = newUsers;
				group.count = newUsers.length;
				group.hasReacted = false;
				updatedReactions[existingGroupIndex] = group;
			}
		} else {
			group.users = [
				...group.users,
				{
					id: currentUser.id,
					name: currentUser.name || null,
					username: currentUser.username || null,
					image: currentUser.image || null
				}
			];
			group.count = group.users.length;
			group.hasReacted = true;
			updatedReactions[existingGroupIndex] = group;
		}
	} else {
		updatedReactions.push({
			emojiId: emoji.id,
			emojiName: emoji.name,
			emojiUrl: emoji.url,
			count: 1,
			users: [
				{
					id: currentUser.id,
					name: currentUser.name || null,
					username: currentUser.username || null,
					image: currentUser.image || null
				}
			],
			hasReacted: true
		});
	}

	return updatedReactions;
}
