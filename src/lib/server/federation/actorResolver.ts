/**
 * @module server/federation/actorResolver
 * @description Résolution à la demande d'instances externes (`known`) et d'acteurs distants (`@pseudo@domaine.tld`)
 * pour la fédération ouverte (Phase 3), avec protection SSRF et respect du bannissement.
 */

import crypto from 'node:crypto';
import { db } from '#lib/server/db/index.ts';
import { instances, user as userTable } from '#lib/server/db/schema/index.ts';
import { and, eq, sql } from 'drizzle-orm';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import {
	buildFederationMediaProxyUrl,
	buildInstanceBaseUrl,
	fetchRemoteInstanceManifest,
	normalizeInstanceDomain,
	sendSignedFederationGet
} from './network';
import type { FederatedInstanceRecord, RemoteActorCard } from './types';
import { parseFederatedHandle, type ParsedFederatedHandle } from './helpers';

export { parseFederatedHandle, type ParsedFederatedHandle };

/**
 * Garantit qu'une instance distante est connue en base (soit déjà enregistrée, soit résolue
 * à la demande via `/.well-known/sauce-instance.json` en `trustLevel: 'known'`).
 * Refuse les instances bannies ou sans fédération activée.
 */
export async function ensureKnownInstance(
	rawDomain: string,
	options?: { refreshKey?: boolean; fetchImpl?: typeof fetch }
): Promise<FederatedInstanceRecord> {
	const domain = normalizeInstanceDomain(rawDomain);

	const existing = await db.query.instances.findFirst({
		where: eq(instances.domain, domain)
	});

	if (existing) {
		if (existing.trustLevel === 'banned') {
			throw new Error(`L'instance "${domain}" est bannie.`);
		}
		if (existing.publicKey && !options?.refreshKey) {
			return existing as FederatedInstanceRecord;
		}
	}

	const manifest = await fetchRemoteInstanceManifest(domain, options?.fetchImpl);
	if (!manifest.isPublic || !manifest.federationEnabled) {
		throw new Error(`La fédération n'est pas activée sur "${domain}".`);
	}

	const now = new Date();
	if (existing) {
		const [updated] = await db
			.update(instances)
			.set({
				displayName: manifest.name,
				description: manifest.description,
				publicKey: manifest.publicKey,
				protocolVersion: manifest.protocolVersion,
				lastSeenAt: now,
				lastError: null
			})
			.where(eq(instances.id, existing.id))
			.returning();
		return updated as FederatedInstanceRecord;
	}

	const [created] = await db
		.insert(instances)
		.values({
			domain,
			displayName: manifest.name,
			description: manifest.description,
			publicKey: manifest.publicKey,
			protocolVersion: manifest.protocolVersion,
			trustLevel: 'known',
			friendshipStatus: 'none',
			lastSeenAt: now
		})
		.returning();

	return created as FederatedInstanceRecord;
}

/**
 * Valide et normalise une carte d'acteur distant issue d'un payload fédéré entrant ou d'un appel `/api/federation/actor`.
 * Bloque toute tentative d'usurpation inter-instances (`remoteActorId` dont l'hôte ne correspond pas à `expectedDomain`).
 */
export function parseAndValidateRemoteActorCard(
	raw: unknown,
	expectedDomain: string
): RemoteActorCard | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (
		typeof obj.remoteActorId !== 'string' ||
		typeof obj.username !== 'string' ||
		typeof obj.homeDomain !== 'string'
	) {
		return null;
	}

	let normalizedExpected: string;
	let normalizedHome: string;
	try {
		normalizedExpected = normalizeInstanceDomain(expectedDomain);
		normalizedHome = normalizeInstanceDomain(obj.homeDomain);
	} catch {
		return null;
	}

	if (normalizedHome !== normalizedExpected) {
		return null;
	}

	// Anti-hijacking : l'URL remoteActorId doit appartenir au même domaine que l'instance signataire
	let actorHost: string;
	try {
		const parsedUrl = new URL(obj.remoteActorId);
		if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
			return null;
		}
		actorHost = normalizeInstanceDomain(parsedUrl.host);
	} catch {
		return null;
	}

	if (actorHost !== normalizedExpected) {
		return null;
	}

	const rawLocalPart = obj.username.includes('@') ? obj.username.split('@')[0] : obj.username;
	const localPart = rawLocalPart.trim().toLowerCase();
	if (!localPart || !/^[a-z0-9._-]{1,64}$/.test(localPart)) {
		return null;
	}

	const alsoKnownAs = Array.isArray(obj.alsoKnownAs)
		? obj.alsoKnownAs
				.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
				.map((x) => x.trim().toLowerCase())
		: undefined;
	const movedToHandle =
		typeof obj.movedToHandle === 'string' && obj.movedToHandle.trim()
			? obj.movedToHandle.trim().toLowerCase()
			: null;

	return {
		remoteActorId: obj.remoteActorId.trim(),
		username: localPart,
		homeDomain: normalizedExpected,
		name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : localPart,
		bio: typeof obj.bio === 'string' ? obj.bio : null,
		avatarPath: typeof obj.avatarPath === 'string' ? obj.avatarPath : null,
		isPublicProfile: obj.isPublicProfile !== false,
		requireFollowRequest: Boolean(obj.requireFollowRequest) || obj.isPublicProfile === false,
		...(alsoKnownAs ? { alsoKnownAs } : {}),
		movedToHandle
	};
}

/**
 * Crée ou met à jour un compte utilisateur distant (`isRemote: true`) dans la table `user`,
 * en protégeant contre le détournement inter-domaines et les collisions de pseudos réattribués.
 */
export async function ensureRemoteUser(card: RemoteActorCard): Promise<{
	id: string;
	username: string;
	name: string;
	image: string | null;
	homeDomain: string;
	remoteActorId: string;
}> {
	const domain = normalizeInstanceDomain(card.homeDomain);
	const validated = parseAndValidateRemoteActorCard(card, domain);
	if (!validated) {
		throw new Error(`Carte d'acteur distant invalide ou incohérente pour "${domain}".`);
	}

	const localPart = validated.username;
	const fullUsername = `${localPart}@${domain}`;
	const proxiedAvatar = buildFederationMediaProxyUrl(domain, validated.avatarPath);
	const now = new Date();

	const existing = await db.query.user.findFirst({
		where: and(
			eq(userTable.remoteActorId, validated.remoteActorId),
			eq(userTable.homeDomain, domain)
		),
		columns: { id: true, profileVisibility: true }
	});

	// Libérer l'éventuelle collision de username si un pseudo a été réattribué sur l'instance distante
	const usernameCollision = await db.query.user.findFirst({
		where: eq(userTable.username, fullUsername),
		columns: { id: true, isRemote: true, homeDomain: true }
	});
	if (
		usernameCollision &&
		usernameCollision.id !== existing?.id &&
		usernameCollision.isRemote &&
		usernameCollision.homeDomain === domain
	) {
		const retiredUsername = `${localPart}__old_${usernameCollision.id.slice(0, 6)}@${domain}`;
		await db
			.update(userTable)
			.set({ username: retiredUsername })
			.where(eq(userTable.id, usernameCollision.id));
	}

	const profileVisibility = {
		isPublicProfile: validated.isPublicProfile,
		bio: true,
		site: false,
		age: false,
		genre: false,
		contactEmail: false,
		requireFollowRequest: validated.requireFollowRequest,
		requireMessageApproval: false,
		showFollowers: true,
		showFollowing: true
	};

	if (existing) {
		const [updated] = await db
			.update(userTable)
			.set({
				username: fullUsername,
				name: validated.name || localPart,
				bio: validated.bio,
				image: proxiedAvatar,
				homeDomain: domain,
				profileVisibility: {
					...profileVisibility,
					...(existing.profileVisibility ?? {}),
					isPublicProfile: validated.isPublicProfile,
					requireFollowRequest: validated.requireFollowRequest
				},
				syncedAt: now
			})
			.where(eq(userTable.id, existing.id))
			.returning({
				id: userTable.id,
				username: userTable.username,
				name: userTable.name,
				image: userTable.image
			});

		return {
			id: updated.id,
			username: updated.username ?? fullUsername,
			name: updated.name,
			image: updated.image,
			homeDomain: domain,
			remoteActorId: validated.remoteActorId
		};
	}

	const id = crypto.randomUUID();
	const syntheticEmail = `remote+${id}@${domain}.federated.invalid`;

	const [inserted] = await db
		.insert(userTable)
		.values({
			id,
			name: validated.name || localPart,
			email: syntheticEmail,
			emailVerified: false,
			image: proxiedAvatar,
			username: fullUsername,
			bio: validated.bio,
			isRemote: true,
			homeDomain: domain,
			remoteActorId: validated.remoteActorId,
			profileVisibility,
			syncedAt: now
		})
		.onConflictDoNothing()
		.returning({
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			image: userTable.image
		});

	if (!inserted) {
		const raced = await db.query.user.findFirst({
			where: and(
				eq(userTable.remoteActorId, validated.remoteActorId),
				eq(userTable.homeDomain, domain)
			),
			columns: { id: true, username: true, name: true, image: true }
		});
		if (raced) {
			return {
				id: raced.id,
				username: raced.username ?? fullUsername,
				name: raced.name,
				image: raced.image,
				homeDomain: domain,
				remoteActorId: validated.remoteActorId
			};
		}
		throw new Error(`Impossible de persister l'acteur distant "${fullUsername}".`);
	}

	return {
		id: inserted.id,
		username: inserted.username ?? fullUsername,
		name: inserted.name,
		image: inserted.image,
		homeDomain: domain,
		remoteActorId: validated.remoteActorId
	};
}

/**
 * Retourne la carte d'acteur d'un utilisateur local pour `GET /api/federation/actor?username=...`.
 * Pour un profil privé (`isPublicProfile === false`), expose uniquement le minimum nécessaire
 * afin de permettre l'envoi d'une demande d'abonnement (sans bio ni avatar privé).
 */
export async function getLocalActorCard(
	rawUsername: string | null | undefined,
	fallbackOrigin?: string
): Promise<RemoteActorCard | null> {
	if (!rawUsername) return null;
	const cleaned = rawUsername.trim().toLowerCase().replace(/^@+/, '');
	if (!cleaned || cleaned.includes('@')) return null;

	const localUser = await db.query.user.findFirst({
		where: and(
			sql`lower(${userTable.username}) = ${cleaned}`,
			eq(userTable.isRemote, false),
			eq(userTable.isBanned, false)
		),
		columns: {
			id: true,
			username: true,
			name: true,
			bio: true,
			image: true,
			profileVisibility: true,
			authorizedMoveFromHandle: true,
			movedToHandle: true
		}
	});

	if (!localUser || !localUser.username || localUser.username === 'system') return null;

	const localDomain = getLocalInstanceDomain(fallbackOrigin);
	const isPublicProfile = localUser.profileVisibility?.isPublicProfile !== false;
	const requireFollowRequest =
		!isPublicProfile || Boolean(localUser.profileVisibility?.requireFollowRequest);

	return {
		remoteActorId: `${buildInstanceBaseUrl(localDomain)}/actors/${localUser.id}`,
		username: localUser.username,
		homeDomain: localDomain,
		name: localUser.name,
		bio: isPublicProfile && localUser.profileVisibility?.bio !== false ? localUser.bio : null,
		avatarPath: isPublicProfile ? localUser.image : null,
		isPublicProfile,
		requireFollowRequest,
		...(localUser.authorizedMoveFromHandle
			? { alsoKnownAs: [localUser.authorizedMoveFromHandle.toLowerCase()] }
			: {}),
		movedToHandle: localUser.movedToHandle ?? null
	};
}

/**
 * Résout à la demande un acteur distant via son handle `@pseudo@domaine.tld` (instance amie ou externe non bannie),
 * puis l'enregistre/met à jour dans la table locale `user`.
 */
export async function resolveRemoteActorByHandle(
	rawHandle: string,
	options?: { fallbackOrigin?: string; fetchImpl?: typeof fetch }
): Promise<{
	id: string;
	username: string;
	name: string;
	image: string | null;
	homeDomain: string;
	remoteActorId: string;
} | null> {
	const parsed = parseFederatedHandle(rawHandle);
	if (!parsed) return null;

	const config = await getFederationCacheConfig();
	if (!config.enabled) return null;

	const localDomain = getLocalInstanceDomain(options?.fallbackOrigin);
	if (parsed.domain === localDomain) return null;

	await ensureKnownInstance(parsed.domain, { fetchImpl: options?.fetchImpl });

	const identity = await getOrCreateInstanceIdentity();
	const pathWithQuery = `/api/federation/actor?username=${encodeURIComponent(parsed.username)}`;

	const res = await sendSignedFederationGet<{ actor?: RemoteActorCard }>({
		targetDomain: parsed.domain,
		pathWithQuery,
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: config.remoteFetchTimeoutMs,
		fetchImpl: options?.fetchImpl
	});

	if (!res.ok || !res.body?.actor) {
		return null;
	}

	const validated = parseAndValidateRemoteActorCard(res.body.actor, parsed.domain);
	if (!validated) {
		return null;
	}

	return ensureRemoteUser(validated);
}

/**
 * Recherche un utilisateur par pseudo (local ou distant) en BDD, et si le pseudo est un handle
 * fédéré (`@pseudo@domaine.tld`) encore absent de la base, le résout à la demande sur l'instance distante
 * (pour toute instance fédérée non bannie).
 */
export async function findOrResolveUserByUsername(
	rawUsername: string,
	options?: { fallbackOrigin?: string; fetchImpl?: typeof fetch }
) {
	const cleaned = rawUsername.trim().replace(/^@+/, '');
	if (!cleaned) return null;

	const existing = await db.query.user.findFirst({
		where: eq(userTable.username, cleaned)
	});
	if (existing) return existing;

	if (!cleaned.includes('@')) return null;

	const parsed = parseFederatedHandle(cleaned);
	if (!parsed) return null;

	const existingNormalized = await db.query.user.findFirst({
		where: eq(userTable.username, parsed.fullHandle)
	});
	if (existingNormalized) return existingNormalized;

	const resolved = await resolveRemoteActorByHandle(parsed.fullHandle, options).catch(() => null);
	if (!resolved) return null;

	return (
		(await db.query.user.findFirst({
			where: eq(userTable.id, resolved.id)
		})) ?? null
	);
}
