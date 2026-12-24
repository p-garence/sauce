import { postVisibilityEnum, postTypeEnum } from '../server/db/schema';
import type { Post } from './db';

export type CarouselItem = {
	type: 'text' | 'image' | 'video';
	content: string;
	poster?: string;
	align?: 'left' | 'center' | 'right';
	/** Indique explicitement si une vidéo possède une piste audio (false lorsque le son a été retiré à la publication). */
	hasAudio?: boolean;
};

/**
 * Coordonnées de recadrage spatial normalisées (entre 0 et 1) relatives aux dimensions natives de la vidéo.
 */
export interface VideoCropRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * Plage temporelle de découpe vidéo (en secondes).
 */
export interface VideoTrimRange {
	start: number;
	end: number;
}

/**
 * Item d'édition utilisé côté client par l'éditeur de carrousel (publier / modifier_post).
 * `file` (création) et `isUploading` (édition) sont optionnels car utilisés
 * différemment selon le contexte : upload différé à la soumission vs upload immédiat.
 */
export type EditorCarouselItem = {
	id: string;
	type: 'text' | 'image' | 'video';
	text: string;
	url: string;
	poster?: string;
	file?: File | null;
	isUploading?: boolean;
	align?: 'left' | 'center' | 'right';
	videoCrop?: VideoCropRect | null;
	videoTrim?: VideoTrimRange | null;
	videoMuted?: boolean;
};

export type PostVisibility = (typeof postVisibilityEnum.enumValues)[number];
export type CommentVisibility = 'inherit' | 'public' | 'network' | 'followers' | 'private';
export type PostType = (typeof postTypeEnum.enumValues)[number];

export type TrendingTagItem = {
	name: string;
	count?: number;
};

export type RssItemData = {
	title: string;
	url: string;
	siteName: string;
	siteUrl: string;
	faviconUrl?: string | null;
	summary?: string | null;
	imageUrl?: string | null;
	publishedAt: Date;
};

import type { AssetPackSummary } from '#lib/assets/types.ts';

export type AttachedAssetPack = AssetPackSummary & {
	isSaved?: boolean;
	isActive?: boolean;
	isLiked?: boolean;
};

export type PostData = {
	id: string;
	author: {
		id: string;
		name: string;
		username: string;
		avatar?: string | null;
		isFollowing?: boolean;
	};
	groupId: string | null;
	content: string | null;
	postType: PostType;
	mediaUrls: CarouselItem[] | null;
	likesCount: number;
	commentsCount: number;
	createdAt: Date;
	isLiked: boolean;
	isHidden: boolean;
	likedAt?: Date;
	visibility: PostVisibility;
	attachedPackId?: string | null;
	attachedPack?: AttachedAssetPack | null;
	tags?: string[];
	isSystem?: boolean;
	rssItem?: RssItemData | null;
	isRemote?: boolean;
	remoteDomain?: string | null;
	remotePostId?: string | null;
	remoteUrl?: string | null;
};

export type ApiPost = Omit<Post, 'createdAt' | 'expiresAt' | 'mediaUrls'> & {
	createdAt: string;
	expiresAt: string | null;
	mediaUrls: CarouselItem[] | null;
	isLiked: boolean;
	isHidden: boolean;
	likedAt?: string;
};

export type PostSortMode = 'chrono' | 'oldest' | 'popular' | 'popular_week';
export type SerializedPost = Omit<PostData, 'createdAt'> & { createdAt: string };

export type CommentData = {
	id: string;
	postId: string;
	authorId: string;
	parentId: string | null;
	content: string;
	likesCount: number;
	isLiked: boolean;
	isPrivate?: boolean;
	createdAt: string;
	updatedAt: string;
	author: {
		id: string;
		username: string;
		image: string | null;
		name: string | null;
	};
	replies?: CommentData[];
	showReplies?: boolean;
	repliesCount?: number;
	isLoadingReplies?: boolean;
	hasMoreReplies?: boolean;
	repliesPage?: number;
};

export type FeedSource =
	'public' | 'following' | 'groups' | 'blend' | 'rss' | 'friends_network' | 'recommended';
export type FeedSortMode = 'chrono' | 'trending' | 'oldest' | 'discussed' | 'random';
export type FeedTimeWindow = '24h' | '7d' | '30d' | 'all';

export type UserFeed = {
	id: string;
	userId: string;
	name: string;
	source: FeedSource;
	groupIds: string[];
	excludedGroupIds?: string[];
	contentTypeFilterMode?: 'all' | 'include' | 'exclude';
	contentTypes?: string[];
	carouselContentTypeFilterMode?: 'all' | 'include' | 'exclude';
	carouselContentTypes?: string[];
	tagFilterMode?: 'all' | 'include' | 'exclude';
	includeTags: string[];
	rssUrls?: string[];
	sortMode: FeedSortMode;
	timeWindow: FeedTimeWindow;
	hideSeen: boolean;
	showStories: boolean;
	blendFeedAId?: string | null;
	blendFeedBId?: string | null;
	blendRatio?: number;
	algoId?: string | null;
	recoServerId?: string | null;
	recoAlgoId?: string | null;
	recoParams?: Record<string, string | number | boolean> | null;
	createdAt: Date | string;
	updatedAt: Date | string;
};

export type PublishLayoutItem =
	| { type: 'text'; text: string; align?: 'left' | 'center' | 'right' }
	| {
			type: 'media';
			videoCrop?: VideoCropRect | null;
			videoTrim?: VideoTrimRange | null;
			videoMuted?: boolean;
	  }
	| {
			type: 'existing_media';
			url: string;
			mediaType: 'image' | 'video';
			poster?: string;
	  };

export interface PostDraftSummary {
	id: string;
	caption: string | null;
	previewText: string;
	thumbnailUrl: string | null;
	thumbnailType: 'image' | 'video' | null;
	slidesCount: number;
	mediaCount: number;
	visibility: PostVisibility;
	hasAttachedPack: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface PostDraftDetail {
	id: string;
	caption: string | null;
	items: CarouselItem[];
	customTags: string[];
	removedTags: string[];
	visibility: PostVisibility;
	groupId: string | null;
	attachedPackId?: string | null;
	createdAt: string;
	updatedAt: string;
}
