import type { PostVisibility } from './posts';

export type StoryItem = {
	id: string;
	authorId: string;
	mediaUrl: string;
	mediaType: 'image' | 'video';
	caption: string | null;
	visibility: PostVisibility;
	groupId: string | null;
	groupName?: string | null;
	groupColor?: string | null;
	groupIcon?: string | null;
	viewsCount?: number;
	likesCount?: number;
	expiresAt: string;
	createdAt: string;
	isViewed: boolean;
	isLiked: boolean;
	isArchived?: boolean;
};

export type StoryBundle = {
	author: {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
	};
	stories: StoryItem[];
	hasUnviewed: boolean;
	hasGroupStory: boolean;
	hasSpecialGroupStory?: boolean;
	isFollowing?: boolean;
	primaryGroupColor?: string | null;
	latestCreatedAt: string;
};
