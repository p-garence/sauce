/**
 * @module types/federation
 * @description Contrats TypeScript partagés (client/serveur) pour la fédération inter-instances.
 */

import type { FriendshipStatus } from './settings';

export type TrustLevel = 'fusion' | 'ally' | 'known' | 'accessible' | 'banned';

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

export interface FederationMediaCacheStats {
	totalBytes: number;
	fileCount: number;
	maxBytes: number;
	usagePercent: number;
}

export interface FederationOutboxStats {
	pending: number;
	processing: number;
	sent: number;
	failed: number;
	recentFailures: Array<{
		id: string;
		targetDomain: string;
		eventType: string;
		attempts: number;
		lastError: string | null;
		createdAt: Date;
	}>;
}

export interface AccountMovePreview {
	federationEnabled: boolean;
	canMoveFederated: boolean;
	reason:
		| 'ok'
		| 'federation_disabled'
		| 'invalid_handle'
		| 'same_instance'
		| 'target_banned'
		| 'target_unreachable';
	reasonMessage: string | null;
	targetHandle: string | null;
	targetDomain: string | null;
	localFollowersCount: number;
	remoteTransferableFollowersCount: number;
	excludedBannedFollowersCount: number;
	excludedBannedDomains: string[];
	totalTransferableFollowersCount: number;
}
