import type { EmojiSet, IconSet } from './db';
import type { FeedSortMode, FeedSource, FeedTimeWindow } from './posts';

export type { IconId } from '../icons/types';

export type UserGroup = {
	id: string;
	name: string;
	icon: string | null;
	color: string;
	membersCount: number;
};

export type ProfileVisibility = {
	isPublicProfile?: boolean;
	bio: boolean;
	site: boolean;
	age: boolean;
	genre: boolean;
	contactEmail: boolean;
	requireFollowRequest: boolean;
	showFollowers: boolean;
	showFollowing: boolean;
	requireMessageApproval: boolean;
	allowMentions?: boolean;
};

export type NotificationSettings = {
	all: boolean;
	follow: boolean;
	message: boolean;
	like: boolean;
	comment: boolean;
};

export type UserSearchResult = {
	id: string;
	username: string;
	name: string | null;
	image: string | null;
	is_following: boolean;
	is_follower: boolean;
};

export type MenuAction = {
	label: string;
	icon?: string;
	iconId?: import('../icons/types').IconId;
	variant?: 'default' | 'danger';
	dividerBelow?: boolean;
	onClick: () => void;
};

export type FormResult = { success?: boolean; message?: string; [key: string]: unknown } | null;

// ==========================================
// CONFIGURATION DYNAMIQUE DE L'INSTANCE
// ==========================================

export interface InstancePerformanceSettings {
	postsPerScroll: number;
	postsPerGrid: number;
	trendingTagsLimit: number;
	messagesPerChat: number;
	notificationsPerLoad: number;
	commentsPerLoad: number;
	usersPerPage: number;
	maxPostsPerRequest: number;
	maxCommentsPerRequest: number;
	maxCommentLength: number;
	maxUsersSearchLimit: number;
	adminItemsPerPage: number;
}

export interface InstancePrivacySettings {
	isPublicInstance: boolean;
	defaultPostVisibility: 'public' | 'followers' | 'group' | 'private' | 'network';
	defaultStoryVisibility: 'public' | 'followers' | 'group' | 'private' | 'network';
	defaultRequireFollowRequest: boolean;
	defaultRequireMessageApproval: boolean;
	defaultShowFollowers: boolean;
	defaultShowFollowing: boolean;
}

export interface InstanceMediaSettings {
	maxMediaSizeMb: number;
	defaultStorageQuotaBytes: number;
	orphanGracePeriodHours: number;
	storyDurationHours: number;
	/** Plafond manuel d'espace disque de l'instance en mode self-hosted (null = illimité). */
	instanceStorageQuotaBytes?: number | null;
}

export interface DefaultGroupConfig {
	name: string;
	color: string;
}

export interface DefaultFeedConfig {
	name: string;
	source: FeedSource;
	sortMode: FeedSortMode;
	timeWindow: FeedTimeWindow;
	icon?: string;
}

export interface InstanceContentDefaults {
	defaultGroups: DefaultGroupConfig[];
	defaultFeeds: DefaultFeedConfig[];
	defaultMaxInvites: number;
	defaultGroupName?: string;
	defaultGroupColor?: string;
	defaultFeedConfig?: Record<string, unknown>;
}

export interface InstanceGeneralSettings {
	instanceName: string;
	instanceDescription: string;
	instanceIconUrl?: string | null;
	instanceRules?: string;
	defaultLocale?: string;
	maintenanceMode: boolean;
}

export type FederationFeedCacheStrategy = 'memory' | 'db';

export interface InstanceFederationSettings {
	enabled: boolean;
	feedCacheStrategy: FederationFeedCacheStrategy;
	feedCacheTtlSeconds: number;
	directorySyncIntervalMinutes: number;
	remoteFetchTimeoutMs: number;
	mediaCacheMaxBytes: number;
	mediaCacheTtlHours: number;
}

export type FriendshipStatus = 'none' | 'pending_out' | 'pending_in' | 'accepted' | 'rejected';

export interface InstanceSettingsData {
	id: string;
	allowedBuiltinIconPacks: string[];
	allowedCustomIconSetIds: string[];
	allowedCustomIconSets?: IconSet[];
	defaultIconPack: string;
	defaultIconSet?: IconSet | null;
	defaultEmojiSets?: EmojiSet[];
	performanceSettings: InstancePerformanceSettings;
	privacySettings: InstancePrivacySettings;
	mediaSettings: InstanceMediaSettings;
	contentDefaults: InstanceContentDefaults;
	generalSettings: InstanceGeneralSettings;
	federationSettings: InstanceFederationSettings;
}
