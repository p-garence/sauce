/**
 * @module server/federation/types
 * @description Contrats TypeScript du protocole de fédération Sauce (manifeste, signatures HTTP, états d'amitié).
 */

import type { AssetPackKind, AssetPackPayload } from '#lib/assets/types.ts';
import type {
	TrustLevel,
	InstanceManifest,
	FederatedInstanceRecord,
	FederationMediaCacheStats,
	FederationOutboxStats
} from '#lib/types/index.ts';

export type {
	TrustLevel,
	InstanceManifest,
	FederatedInstanceRecord,
	FederationMediaCacheStats,
	FederationOutboxStats
};

export const FEDERATION_PROTOCOL_VERSION = '1.0';
export const FEDERATION_SOFTWARE_NAME = 'sauce-social';

export interface SignedFederationHeaders {
	'x-sauce-instance': string;
	'x-sauce-timestamp': string;
	'x-sauce-signature': string;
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

export interface FederatedAssetPackPayload {
	remotePackId: string;
	sourceDomain: string;
	kind: AssetPackKind;
	name: string;
	description: string | null;
	payload: AssetPackPayload;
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
	attachedPack?: FederatedAssetPackPayload | null;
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

export type FederationEventType =
	| 'ActorUpdate'
	| 'FollowRequest'
	| 'FollowAccept'
	| 'FollowReject'
	| 'Unfollow'
	| 'PostUpsert'
	| 'PostDelete'
	| 'LikePost'
	| 'UnlikePost'
	| 'CreateComment'
	| 'UpdateComment'
	| 'DeleteComment'
	| 'DirectMessage'
	| 'DirectMessageUpdate'
	| 'DirectMessageDelete'
	| 'GroupChatSync'
	| 'GroupChatMessage'
	| 'GroupChatMessageUpdate'
	| 'GroupChatMessageDelete'
	| 'GroupChatLeave'
	| 'GroupChatAdminAction'
	| 'AccountMoved'
	| 'AssetPackLike'
	| 'StoryUpsert'
	| 'StoryDelete'
	| 'StoryLike';

export interface FederationInboxEnvelope {
	eventId: string;
	eventType: FederationEventType;
	payload: Record<string, unknown>;
}

export interface RemoteActorCard {
	remoteActorId: string;
	username: string;
	homeDomain: string;
	name: string;
	bio: string | null;
	avatarPath: string | null;
	isPublicProfile: boolean;
	requireFollowRequest: boolean;
	alsoKnownAs?: string[];
	movedToHandle?: string | null;
}
