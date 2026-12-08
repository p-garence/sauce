/**
 * @module server/federation/types
 * @description Contrats TypeScript du protocole de fédération Sauce (manifeste, signatures HTTP, états d'amitié).
 */

import type { FriendshipStatus } from '$lib/types';
import type { TrustLevel } from '$lib/server/db/schema/enums';

export const FEDERATION_PROTOCOL_VERSION = '1.0';
export const FEDERATION_SOFTWARE_NAME = 'sauce-social';

export interface InstanceManifest {
	domain: string;
	name: string;
	description: string;
	software: string;
	version: string;
	protocolVersion: string;
	isPublic: boolean;
	federationEnabled: boolean;
	publicKey: string;
	fingerprint: string;
}

export interface SignedFederationHeaders {
	'x-sauce-instance': string;
	'x-sauce-timestamp': string;
	'x-sauce-signature': string;
}

export interface FederatedInstanceRecord {
	id: string;
	domain: string;
	displayName: string | null;
	description: string | null;
	publicKey: string | null;
	protocolVersion: string | null;
	trustLevel: TrustLevel;
	friendshipStatus: FriendshipStatus;
	lastSeenAt: Date | null;
	lastError: string | null;
	addedAt: Date;
}

export interface FederatedDirectoryProfile {
	remoteActorId: string;
	username: string;
	name: string;
	bio: string | null;
	avatarPath: string | null;
	updatedAt: string;
}

export interface FederatedPostMediaItem {
	type: 'text' | 'image' | 'video';
	content: string;
	poster?: string;
	align?: 'left' | 'center' | 'right';
}

export interface FederatedPostItem {
	id: string;
	sourceDomain: string;
	author: {
		remoteActorId: string;
		username: string;
		name: string;
		avatarPath: string | null;
	};
	content: string | null;
	postType: string;
	mediaUrls: FederatedPostMediaItem[] | null;
	tags: string[];
	likesCount: number;
	commentsCount: number;
	createdAt: string;
	remoteUrl: string;
}

export interface FederatedFeedResponse {
	domain: string;
	posts: FederatedPostItem[];
	nextCursor: string | null;
}

export interface FederationMediaCacheStats {
	totalBytes: number;
	fileCount: number;
	maxBytes: number;
	usagePercent: number;
}
