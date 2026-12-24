/**
 * @module server/federation/directory
 * @description Exposition de l'annuaire public local et synchronisation des profils publics d'instances amies dans `user`.
 */

import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	chatParticipants,
	comments,
	federationOutbox,
	follows,
	instances,
	postLikes,
	posts,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { isPublicProfileSql } from '#lib/server/permissions/index.ts';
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
 * Expression SQL indiquant si un utilisateur distant possède au moins une relation locale
 * (abonnement, discussion, publication matérialisée ou commentaire) devant empêcher sa suppression automatique.
 */
function hasNoLocalRelationshipsSql() {
	return sql`
		NOT EXISTS (SELECT 1 FROM ${follows} f WHERE f.follower_id = ${userTable.id} OR f.following_id = ${userTable.id})
		AND NOT EXISTS (SELECT 1 FROM ${chatParticipants} cp WHERE cp.user_id = ${userTable.id})
		AND NOT EXISTS (SELECT 1 FROM ${posts} p WHERE p.author_id = ${userTable.id})
		AND NOT EXISTS (SELECT 1 FROM ${comments} c WHERE c.author_id = ${userTable.id})
		AND NOT EXISTS (SELECT 1 FROM ${postLikes} pl WHERE pl.user_id = ${userTable.id})
	`;
}

/**
 * Synchronise l'annuaire public d'une instance amie (`ally`) vers la table `user` (`isRemote = true`).
 * Ne supprime JAMAIS un compte distant ayant des abonnements, posts, commentaires ou discussions locales :
 * s'il disparaît de l'annuaire public (ex: passé en profil privé), il est basculé en `isPublicProfile = false`.
 * Seuls les profils distants purement orphelins (sans aucune relation locale) sont nettoyés.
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

	const directoryLimit = 200;
	const res = await sendSignedFederationGet<{
		domain?: string;
		profiles?: FederatedDirectoryProfile[];
	}>({
		targetDomain: domain,
		pathWithQuery: `/api/federation/directory?limit=${directoryLimit}`,
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: config.remoteFetchTimeoutMs,
		fetchImpl: options?.fetchImpl
	});

	if (!res.ok || !res.body || !Array.isArray(res.body.profiles)) {
		throw new Error(`Échec de synchronisation de l'annuaire de "${domain}" (HTTP ${res.status}).`);
	}

	const now = new Date();
	const existingRows = await db
		.select({
			id: userTable.id,
			remoteActorId: userTable.remoteActorId,
			username: userTable.username,
			profileVisibility: userTable.profileVisibility
		})
		.from(userTable)
		.where(and(eq(userTable.isRemote, true), eq(userTable.homeDomain, domain)));

	const existingByActorId = new Map<string, (typeof existingRows)[number]>();
	const existingByUsername = new Map<string, (typeof existingRows)[number]>();
	for (const row of existingRows) {
		if (row.remoteActorId) existingByActorId.set(row.remoteActorId, row);
		if (row.username) existingByUsername.set(row.username, row);
	}

	const activeActorIds = new Set<string>();

	for (const p of res.body.profiles) {
		if (!p || typeof p.username !== 'string' || !p.username.trim() || !p.remoteActorId) {
			continue;
		}
		// Vérifier que remoteActorId appartient bien au domaine interrogé
		try {
			const actorHost = normalizeInstanceDomain(new URL(p.remoteActorId).host);
			if (actorHost !== domain) continue;
		} catch {
			continue;
		}

		const cleanUsername = p.username.trim().toLowerCase();
		if (!/^[a-z0-9._-]{1,64}$/.test(cleanUsername)) continue;

		const federatedUsername = `${cleanUsername}@${domain}`;
		const proxyAvatar = buildFederationMediaProxyUrl(domain, p.avatarPath);
		activeActorIds.add(p.remoteActorId);

		const existing = existingByActorId.get(p.remoteActorId);

		// Gestion collision de pseudo réattribué sur l'instance distante
		const collision = existingByUsername.get(federatedUsername);
		if (collision && collision.id !== existing?.id) {
			const retired = `${cleanUsername}__old_${collision.id.slice(0, 6)}@${domain}`;
			await db.update(userTable).set({ username: retired }).where(eq(userTable.id, collision.id));
			existingByUsername.delete(federatedUsername);
		}

		if (existing) {
			const baseVisibility = {
				isPublicProfile: true,
				bio: true,
				site: false,
				age: false,
				genre: false,
				contactEmail: false,
				requireFollowRequest: false,
				requireMessageApproval: false,
				showFollowers: true,
				showFollowing: true
			};
			await db
				.update(userTable)
				.set({
					name: p.name?.trim() || cleanUsername,
					username: federatedUsername,
					bio: p.bio ?? null,
					image: proxyAvatar,
					homeDomain: domain,
					isRemote: true,
					profileVisibility: {
						...baseVisibility,
						...(existing.profileVisibility ?? {}),
						isPublicProfile: true
					},
					syncedAt: now
				})
				.where(eq(userTable.id, existing.id));
		} else {
			const actorHash = crypto
				.createHash('sha256')
				.update(p.remoteActorId)
				.digest('hex')
				.slice(0, 16);
			const technicalEmail = `remote+${actorHash}@${domain}.federated.invalid`;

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

	let removedCount = 0;
	const isCompleteDirectory = res.body.profiles.length < directoryLimit;

	if (isCompleteDirectory) {
		const absentRows = existingRows.filter(
			(r) => !r.remoteActorId || !activeActorIds.has(r.remoteActorId)
		);
		if (absentRows.length > 0) {
			const absentIds = absentRows.map((r) => r.id);

			// 1. Supprimer uniquement les profils absents totalement orphelins (sans aucune relation locale)
			const deletedOrphans = await db
				.delete(userTable)
				.where(
					and(
						eq(userTable.isRemote, true),
						eq(userTable.homeDomain, domain),
						inArray(userTable.id, absentIds),
						hasNoLocalRelationshipsSql()
					)
				)
				.returning({ id: userTable.id });
			removedCount = deletedOrphans.length;

			// 2. Pour ceux ayant des relations locales (ex: profil passé en privé), basculer isPublicProfile à false
			const deletedSet = new Set(deletedOrphans.map((d) => d.id));
			const keptAbsent = absentRows.filter((r) => !deletedSet.has(r.id));
			const privateBaseVisibility = {
				isPublicProfile: false,
				bio: true,
				site: false,
				age: false,
				genre: false,
				contactEmail: false,
				requireFollowRequest: true,
				requireMessageApproval: false,
				showFollowers: true,
				showFollowing: true
			};
			for (const kept of keptAbsent) {
				if (kept.profileVisibility?.isPublicProfile !== false) {
					await db
						.update(userTable)
						.set({
							profileVisibility: {
								...privateBaseVisibility,
								...(kept.profileVisibility ?? {}),
								isPublicProfile: false,
								requireFollowRequest: true
							}
						})
						.where(eq(userTable.id, kept.id));
				}
			}
		}
	}

	return { domain, syncedCount: activeActorIds.size, removedCount };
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
 * Nettoie uniquement les profils distants orphelins (sans follow, DM, post ni commentaire local)
 * lorsqu'une relation d'amitié inter-instances est retirée sans bannissement (`trustLevel = 'known'`).
 */
export async function purgeOrphanRemoteProfilesForDomain(rawDomain: string): Promise<number> {
	const domain = normalizeInstanceDomain(rawDomain);
	const deleted = await db
		.delete(userTable)
		.where(
			and(
				eq(userTable.isRemote, true),
				eq(userTable.homeDomain, domain),
				hasNoLocalRelationshipsSql()
			)
		)
		.returning({ id: userTable.id });
	return deleted.length;
}

/**
 * Supprime tous les profils distants pour un domaine banni/supprimé (defederation),
 * annule les événements Outbox en attente vers ce domaine et recalcule les compteurs locaux impactés.
 */
export async function purgeRemoteProfilesForDomain(rawDomain: string): Promise<number> {
	const domain = normalizeInstanceDomain(rawDomain);

	await db
		.update(federationOutbox)
		.set({
			status: 'failed',
			lastError: 'Instance cible bannie ou supprimée.'
		})
		.where(
			and(
				eq(federationOutbox.targetDomain, domain),
				inArray(federationOutbox.status, ['pending', 'processing'])
			)
		);

	const remoteUsers = await db
		.select({ id: userTable.id })
		.from(userTable)
		.where(and(eq(userTable.isRemote, true), eq(userTable.homeDomain, domain)));

	if (remoteUsers.length === 0) return 0;
	const remoteIds = remoteUsers.map((u) => u.id);

	// Collecter les utilisateurs et posts locaux dont les compteurs seront affectés par le ON DELETE CASCADE
	const [affectedFollowingRows, affectedFollowerRows, affectedLikedPosts, affectedCommentedPosts] =
		await Promise.all([
			db
				.selectDistinct({ userId: follows.followerId })
				.from(follows)
				.where(and(inArray(follows.followingId, remoteIds), eq(follows.status, 'accepted'))),
			db
				.selectDistinct({ userId: follows.followingId })
				.from(follows)
				.where(and(inArray(follows.followerId, remoteIds), eq(follows.status, 'accepted'))),
			db
				.selectDistinct({ postId: postLikes.postId })
				.from(postLikes)
				.where(inArray(postLikes.userId, remoteIds)),
			db
				.selectDistinct({ postId: comments.postId })
				.from(comments)
				.where(inArray(comments.authorId, remoteIds))
		]);

	const deleted = await db
		.delete(userTable)
		.where(inArray(userTable.id, remoteIds))
		.returning({ id: userTable.id });

	const affectedUserIds = Array.from(
		new Set([
			...affectedFollowingRows.map((r) => r.userId),
			...affectedFollowerRows.map((r) => r.userId)
		])
	);
	for (const uid of affectedUserIds) {
		await db.execute(sql`
			UPDATE "user"
			SET
				followers_count = (SELECT count(*)::int FROM follows WHERE following_id = ${uid} AND status = 'accepted'),
				following_count = (SELECT count(*)::int FROM follows WHERE follower_id = ${uid} AND status = 'accepted')
			WHERE id = ${uid}
		`);
	}

	const affectedPostIds = Array.from(
		new Set([
			...affectedLikedPosts.map((r) => r.postId),
			...affectedCommentedPosts.map((r) => r.postId)
		])
	);
	for (const pid of affectedPostIds) {
		await db.execute(sql`
			UPDATE posts
			SET
				likes_count = (SELECT count(*)::int FROM post_likes WHERE post_id = ${pid}),
				comments_count = (SELECT count(*)::int FROM comments WHERE post_id = ${pid} AND content != '[deleted]')
			WHERE id = ${pid}
		`);
	}

	return deleted.length;
}
