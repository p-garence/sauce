/**
 * @module server/federation/directory
 * @description Exposition de l'annuaire public local et synchronisation des profils publics d'instances amies dans `user`.
 */

import crypto from 'node:crypto';
import { and, desc, eq, isNotNull, ne, notInArray } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { instances, user as userTable } from '$lib/server/db/schema';
import { isPublicProfileSql } from '$lib/server/permissions';
import { assertLocalFederationEnabled, getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import {
	buildFederationMediaProxyUrl,
	buildInstanceBaseUrl,
	normalizeInstanceDomain,
	sendSignedFederationGet
} from './network';
import type { FederatedDirectoryProfile } from './types';

let lastDirectorySyncAtMs = 0;

/**
 * Retourne les profils locaux publics (`isPublicProfile = true`) exposables aux instances amies.
 * Ne renvoie jamais de comptes bannis, distants ou privés, ni d'adresses e-mail.
 */
export async function getLocalPublicDirectory(options?: {
	fallbackOrigin?: string;
	limit?: number;
}): Promise<{ domain: string; profiles: FederatedDirectoryProfile[] }> {
	await assertLocalFederationEnabled();
	const domain = getLocalInstanceDomain(options?.fallbackOrigin);
	const baseUrl = buildInstanceBaseUrl(domain);
	const limit = Math.min(500, Math.max(1, options?.limit ?? 200));

	const rows = await db
		.select({
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			bio: userTable.bio,
			image: userTable.image,
			profileVisibility: userTable.profileVisibility,
			updatedAt: userTable.updatedAt
		})
		.from(userTable)
		.where(
			and(
				eq(userTable.isRemote, false),
				eq(userTable.isBanned, false),
				isNotNull(userTable.username),
				ne(userTable.username, 'system'),
				isPublicProfileSql(userTable.id)
			)
		)
		.orderBy(desc(userTable.updatedAt))
		.limit(limit);

	const profiles: FederatedDirectoryProfile[] = rows
		.filter((r): r is typeof r & { username: string } => Boolean(r.username))
		.map((r) => ({
			remoteActorId: `${baseUrl}/actors/${r.id}`,
			username: r.username,
			name: r.name,
			bio: r.profileVisibility?.bio !== false ? r.bio : null,
			avatarPath: r.image || null,
			updatedAt: r.updatedAt.toISOString()
		}));

	return { domain, profiles };
}

/**
 * Synchronise l'annuaire public d'une instance amie (`ally`) vers la table `user` (`isRemote = true`).
 * Purge les profils distants qui ont disparu de l'annuaire public (ex: passés privés ou supprimés).
 */
export async function syncInstanceDirectory(
	rawDomain: string,
	options?: { fallbackOrigin?: string; fetchImpl?: typeof fetch }
): Promise<{ domain: string; syncedCount: number; removedCount: number }> {
	await assertLocalFederationEnabled();
	const domain = normalizeInstanceDomain(rawDomain);
	const localDomain = getLocalInstanceDomain(options?.fallbackOrigin);
	const [config, identity] = await Promise.all([
		getFederationCacheConfig(),
		getOrCreateInstanceIdentity()
	]);

	const res = await sendSignedFederationGet<{
		domain?: string;
		profiles?: FederatedDirectoryProfile[];
	}>({
		targetDomain: domain,
		pathWithQuery: '/api/federation/directory?limit=200',
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: config.remoteFetchTimeoutMs,
		fetchImpl: options?.fetchImpl
	});

	if (!res.ok || !res.body || !Array.isArray(res.body.profiles)) {
		throw new Error(`Échec de synchronisation de l'annuaire de "${domain}" (HTTP ${res.status}).`);
	}

	const now = new Date();
	const activeActorIds: string[] = [];

	for (const p of res.body.profiles) {
		if (!p || typeof p.username !== 'string' || !p.username.trim() || !p.remoteActorId) {
			continue;
		}
		const cleanUsername = p.username.trim().toLowerCase();
		const federatedUsername = `${cleanUsername}@${domain}`;
		const proxyAvatar = buildFederationMediaProxyUrl(domain, p.avatarPath);
		const actorHash = crypto
			.createHash('sha256')
			.update(p.remoteActorId)
			.digest('hex')
			.slice(0, 16);
		const technicalEmail = `remote+${actorHash}@${domain}`;
		activeActorIds.push(p.remoteActorId);

		const [existing] = await db
			.select({ id: userTable.id })
			.from(userTable)
			.where(eq(userTable.remoteActorId, p.remoteActorId))
			.limit(1);

		if (existing) {
			await db
				.update(userTable)
				.set({
					name: p.name?.trim() || cleanUsername,
					username: federatedUsername,
					bio: p.bio ?? null,
					image: proxyAvatar,
					homeDomain: domain,
					isRemote: true,
					syncedAt: now
				})
				.where(eq(userTable.id, existing.id));
		} else {
			await db
				.insert(userTable)
				.values({
					id: crypto.randomUUID(),
					name: p.name?.trim() || cleanUsername,
					email: technicalEmail,
					emailVerified: false,
					username: federatedUsername,
					bio: p.bio ?? null,
					image: proxyAvatar,
					hasCompletedSetup: true,
					isRemote: true,
					homeDomain: domain,
					remoteActorId: p.remoteActorId,
					syncedAt: now
				})
				.onConflictDoNothing();
		}
	}

	let removedCount: number;
	if (activeActorIds.length > 0) {
		const removed = await db
			.delete(userTable)
			.where(
				and(
					eq(userTable.isRemote, true),
					eq(userTable.homeDomain, domain),
					notInArray(userTable.remoteActorId, activeActorIds)
				)
			)
			.returning({ id: userTable.id });
		removedCount = removed.length;
	} else {
		const removed = await db
			.delete(userTable)
			.where(and(eq(userTable.isRemote, true), eq(userTable.homeDomain, domain)))
			.returning({ id: userTable.id });
		removedCount = removed.length;
	}

	return { domain, syncedCount: activeActorIds.length, removedCount };
}

/**
 * Synchronise l'annuaire public de toutes les instances amies actives (`friendshipStatus = 'accepted'`).
 * Respecte `directorySyncIntervalMinutes` sauf si `force: true`.
 */
export async function syncAllFriendDirectories(options?: {
	force?: boolean;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<{
	skipped: boolean;
	results: Array<{ domain: string; syncedCount: number; error?: string }>;
}> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return { skipped: true, results: [] };

	const intervalMs = config.directorySyncIntervalMinutes * 60 * 1000;
	if (!options?.force && Date.now() - lastDirectorySyncAtMs < intervalMs) {
		return { skipped: true, results: [] };
	}
	lastDirectorySyncAtMs = Date.now();

	const friends = await db
		.select({ domain: instances.domain })
		.from(instances)
		.where(and(eq(instances.friendshipStatus, 'accepted'), ne(instances.trustLevel, 'banned')));

	const settled = await Promise.allSettled(
		friends.map((f) =>
			syncInstanceDirectory(f.domain, {
				fallbackOrigin: options?.fallbackOrigin,
				fetchImpl: options?.fetchImpl
			})
		)
	);

	const results = friends.map((f, idx) => {
		const outcome = settled[idx];
		if (outcome.status === 'fulfilled') {
			return { domain: f.domain, syncedCount: outcome.value.syncedCount };
		}
		const message = outcome.reason instanceof Error ? outcome.reason.message : 'Erreur réseau';
		return { domain: f.domain, syncedCount: 0, error: message };
	});

	return { skipped: false, results };
}

/**
 * Supprime immédiatement tous les profils distants mis en cache pour un domaine donné (blocage / révocation).
 */
export async function purgeRemoteProfilesForDomain(rawDomain: string): Promise<number> {
	const domain = normalizeInstanceDomain(rawDomain);
	const deleted = await db
		.delete(userTable)
		.where(and(eq(userTable.isRemote, true), eq(userTable.homeDomain, domain)))
		.returning({ id: userTable.id });
	return deleted.length;
}
