/**
 * @module types/media
 * @description Contrats TypeScript partagés pour la gestion des médias et du stockage utilisateur.
 */

export interface UserMediaPostItem {
	id: string;
	content: string | null;
	createdAt: Date;
	mediaCount: number;
	totalSizeBytes: number;
	thumbnail: string | null;
	postType: string;
}

export interface UserMediaStoryItem {
	id: string;
	mediaUrl: string;
	mediaType: 'image' | 'video';
	caption: string | null;
	createdAt: Date;
	expiresAt: Date;
	isArchived: boolean;
	isExpired: boolean;
	totalSizeBytes: number;
	visibility: 'public' | 'network' | 'followers' | 'private' | 'group';
	groupId: string | null;
}

export interface UserMediaMessageItem {
	id: string;
	chatId: string;
	chatTitle: string;
	mediaUrl: string;
	mediaType: 'image' | 'video' | 'file' | 'audio';
	mediaName: string | null;
	content: string | null;
	createdAt: Date;
	totalSizeBytes: number;
}

export interface UserMediaIconSetItem {
	id: string;
	name: string;
	iconCount: number;
	totalSizeBytes: number;
	createdAt: Date;
}

export interface UserMediaEmojiSetItem {
	id: string;
	name: string;
	emojiCount: number;
	totalSizeBytes: number;
	createdAt: Date;
}

export type InstanceStorageQuotaSource =
	'managed' | 'managed_unconfigured' | 'env' | 'settings' | 'unlimited';

export interface ServerAppStorageStats {
	totalAppBytes: number;
	backupsBytes: number;
	federationCacheBytes: number;
	federationCacheReservedBytes: number;
	totalDataBytes: number;
	allocatedBytes: number;
	quotaBytes: number | null;
	quotaSource: InstanceStorageQuotaSource;
	canEditQuota: boolean;
	isManagedHosting: boolean;
	vitrineUrl: string | null;
	freeDiskBytes: number;
	totalDiskBytes: number;
	hostFreeDiskBytes: number;
	hostTotalDiskBytes: number;
	uploadsCount: number;
}

export interface UserMediaUsage {
	totalBytes: number;
	quotaBytes: number;
	posts: UserMediaPostItem[];
	stories: UserMediaStoryItem[];
	messages: UserMediaMessageItem[];
	iconSets: UserMediaIconSetItem[];
	emojiSets: UserMediaEmojiSetItem[];
	serverStats?: ServerAppStorageStats;
}
