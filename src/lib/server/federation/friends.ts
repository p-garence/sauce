/**
 * @module server/federation/friends
 * @description Service métier de gestion des instances fédérées et de la poignée de main mutuelle « Instances Amies ».
 */

import { desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { assetPacks, chats, instances, stories } from '#lib/server/db/schema/index.ts';
import type { TrustLevel } from '#lib/server/db/schema/enums.ts';
import { assertLocalFederationEnabled } from './cacheConfig';
import { verifyFederationSignature } from './crypto';
import { purgeOrphanRemoteProfilesForDomain, purgeRemoteProfilesForDomain } from './directory';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { purgeFederationMediaCache } from './mediaProxy';
import {
	fetchRemoteInstanceManifest,
	normalizeInstanceDomain,
	sendSignedFederationPost
} from './network';
import { purgeRemoteFeedCache } from './remoteFeed';
import type { FederatedInstanceRecord, InstanceManifest } from './types';

export { assertLocalFederationEnabled };

/**
 * Liste toutes les instances connues, amies, en attente ou bloquées.
 */
export async function getInstances(): Promise<FederatedInstanceRecord[]> {
	const rows = await db.query.instances.findMany({
		orderBy: [desc(instances.addedAt)]
	});
	return rows as FederatedInstanceRecord[];
}

/**
 * Enregistre une instance dans l'annuaire local (utilisé aussi par `/api/instances`).
 */
export async function registerInstance(domain: string, trustLevel: TrustLevel = 'known') {
	const cleanDomain = normalizeInstanceDomain(domain);

	const [created] = await db
		.insert(instances)
		.values({
			domain: cleanDomain,
			trustLevel
		})
		.onConflictDoNothing()
		.returning();

	if (!created) {
		const [existing] = await db.select().from(instances).where(eq(instances.domain, cleanDomain));
		return existing;
	}

	return created;
}

/**
 * Met à jour le niveau de confiance d'une instance.
 */
export async function updateInstanceTrust(id: string, trustLevel: TrustLevel) {
	const [updated] = await db
		.update(instances)
		.set({ trustLevel })
		.where(eq(instances.id, id))
		.returning();

	if (!updated) throw new Error('Instance introuvable.');
	return updated;
}

/**
 * Supprime une instance de l'annuaire local et purge ses données distantes mises en cache.
 */
export async function deleteInstance(id: string) {
	const [existing] = await db
		.select({ domain: instances.domain })
		.from(instances)
		.where(eq(instances.id, id))
		.limit(1);

	await db.delete(instances).where(eq(instances.id, id));

	if (existing?.domain) {
		await Promise.all([
			purgeRemoteProfilesForDomain(existing.domain).catch(() => {}),
			purgeRemoteFeedCache(existing.domain).catch(() => {}),
			purgeFederationMediaCache(existing.domain).catch(() => {})
		]);
	}

	return { success: true, deletedInstanceId: id };
}

/**
 * Met à jour ou insère les métadonnées d'une instance à partir de son manifeste vérifié.
 */
async function upsertInstanceFromManifest(
	manifest: InstanceManifest,
	extra?: {
		trustLevel?: TrustLevel;
		friendshipStatus?: string;
		lastError?: string | null;
	}
) {
	const now = new Date();
	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, manifest.domain))
		.limit(1);

	if (existing) {
		const [updated] = await db
			.update(instances)
			.set({
				displayName: manifest.name,
				description: manifest.description,
				publicKey: manifest.publicKey,
				protocolVersion: manifest.protocolVersion,
				lastSeenAt: now,
				lastError: extra?.lastError !== undefined ? extra.lastError : null,
				...(extra?.trustLevel ? { trustLevel: extra.trustLevel } : {}),
				...(extra?.friendshipStatus ? { friendshipStatus: extra.friendshipStatus } : {})
			})
			.where(eq(instances.id, existing.id))
			.returning();
		return updated;
	}

	const [created] = await db
		.insert(instances)
		.values({
			domain: manifest.domain,
			displayName: manifest.name,
			description: manifest.description,
			publicKey: manifest.publicKey,
			protocolVersion: manifest.protocolVersion,
			trustLevel: extra?.trustLevel ?? 'known',
			friendshipStatus: extra?.friendshipStatus ?? 'none',
			lastSeenAt: now,
			lastError: extra?.lastError ?? null
		})
		.returning();

	return created;
}

/**
 * Interroge le manifeste distant d'une instance enregistrée pour vérifier sa disponibilité et actualiser ses métadonnées.
 */
export async function pingFederatedInstance(
	id: string,
	fetchImpl: typeof fetch = fetch
): Promise<FederatedInstanceRecord> {
	const [existing] = await db.select().from(instances).where(eq(instances.id, id)).limit(1);
	if (!existing) throw new Error('Instance introuvable.');

	try {
		const manifest = await fetchRemoteInstanceManifest(existing.domain, fetchImpl);
		const updated = await upsertInstanceFromManifest(manifest, { lastError: null });
		return updated as FederatedInstanceRecord;
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Serveur injoignable.';
		const [updated] = await db
			.update(instances)
			.set({ lastError: message })
			.where(eq(instances.id, existing.id))
			.returning();
		return updated as FederatedInstanceRecord;
	}
}

/**
 * Envoie une demande d'amitié mutuelle signée Ed25519 à une instance distante.
 */
export async function sendFriendRequest(params: {
	rawDomain: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<FederatedInstanceRecord> {
	await assertLocalFederationEnabled();
	const fetchImpl = params.fetchImpl ?? fetch;
	const targetDomain = normalizeInstanceDomain(params.rawDomain);
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);

	if (targetDomain === localDomain) {
		throw new Error('Vous ne pouvez pas ajouter votre propre instance en amie.');
	}

	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, targetDomain))
		.limit(1);

	if (existing?.trustLevel === 'banned') {
		throw new Error("Cette instance est bloquée. Débloquez-la d'abord.");
	}
	if (existing?.friendshipStatus === 'accepted') {
		throw new Error('Cette instance est déjà dans vos instances amies.');
	}

	const manifest = await fetchRemoteInstanceManifest(targetDomain, fetchImpl);
	if (!manifest.isPublic || !manifest.federationEnabled) {
		throw new Error(`L'instance "${targetDomain}" n'a pas activé la fédération publique.`);
	}

	const identity = await getOrCreateInstanceIdentity();
	const response = await sendSignedFederationPost({
		targetDomain: manifest.domain,
		path: '/api/federation/friend-request',
		payload: { fromDomain: localDomain },
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		fetchImpl
	});

	if (!response.ok) {
		const remoteError =
			typeof response.body.error === 'string'
				? response.body.error
				: `Refus du serveur distant (HTTP ${response.status}).`;
		throw new Error(remoteError);
	}

	// Si l'instance distante a déjà accepté immédiatement (croisement de demandes)
	const acceptedImmediately = response.body.status === 'accepted';
	const updated = await upsertInstanceFromManifest(manifest, {
		trustLevel: acceptedImmediately ? 'ally' : existing?.trustLevel || 'known',
		friendshipStatus: acceptedImmediately ? 'accepted' : 'pending_out',
		lastError: null
	});

	return updated as FederatedInstanceRecord;
}

/**
 * Accepte une demande d'amitié entrante (`pending_in`) et notifie l'instance distante.
 */
export async function acceptIncomingFriendRequest(params: {
	instanceId: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<FederatedInstanceRecord> {
	await assertLocalFederationEnabled();
	const fetchImpl = params.fetchImpl ?? fetch;
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);

	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.id, params.instanceId))
		.limit(1);

	if (!existing) throw new Error('Instance introuvable.');
	if (existing.friendshipStatus !== 'pending_in') {
		throw new Error("Aucune demande d'amitié entrante en attente pour cette instance.");
	}

	const identity = await getOrCreateInstanceIdentity();
	const response = await sendSignedFederationPost({
		targetDomain: existing.domain,
		path: '/api/federation/friend-accept',
		payload: { fromDomain: localDomain },
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		fetchImpl
	});

	if (!response.ok) {
		const remoteError =
			typeof response.body.error === 'string'
				? response.body.error
				: `Impossible de confirmer l'amitié auprès de "${existing.domain}" (HTTP ${response.status}).`;
		throw new Error(remoteError);
	}

	const [updated] = await db
		.update(instances)
		.set({
			trustLevel: 'ally',
			friendshipStatus: 'accepted',
			lastSeenAt: new Date(),
			lastError: null
		})
		.where(eq(instances.id, existing.id))
		.returning();

	return updated as FederatedInstanceRecord;
}

/**
 * Retire une amitié, annule une demande sortante ou refuse une demande entrante (notifie l'autre instance en best-effort).
 */
export async function revokeFriendship(params: {
	instanceId: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<FederatedInstanceRecord> {
	const fetchImpl = params.fetchImpl ?? fetch;
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);

	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.id, params.instanceId))
		.limit(1);

	if (!existing) throw new Error('Instance introuvable.');

	// Notification best-effort de l'instance distante
	try {
		const identity = await getOrCreateInstanceIdentity();
		await sendSignedFederationPost({
			targetDomain: existing.domain,
			path: '/api/federation/friend-revoke',
			payload: { fromDomain: localDomain },
			senderDomain: localDomain,
			privateKeyPem: identity.privateKeyPem,
			fetchImpl
		});
	} catch {
		// On applique quand même la révocation locale même si l'instance distante est hors ligne
	}

	const [updated] = await db
		.update(instances)
		.set({
			trustLevel: existing.trustLevel === 'banned' ? 'banned' : 'known',
			friendshipStatus: 'none'
		})
		.where(eq(instances.id, existing.id))
		.returning();

	await Promise.all([
		purgeOrphanRemoteProfilesForDomain(existing.domain).catch(() => {}),
		purgeRemoteFeedCache(existing.domain).catch(() => {})
	]);

	return updated as FederatedInstanceRecord;
}

/**
 * Bloque une instance (defederation) et révoque toute amitié existante.
 */
export async function blockFederatedInstance(params: {
	instanceId: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<FederatedInstanceRecord> {
	const fetchImpl = params.fetchImpl ?? fetch;
	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.id, params.instanceId))
		.limit(1);

	if (!existing) throw new Error('Instance introuvable.');

	if (existing.friendshipStatus === 'accepted' || existing.friendshipStatus === 'pending_out') {
		await revokeFriendship({
			instanceId: existing.id,
			fallbackOrigin: params.fallbackOrigin,
			fetchImpl
		});
	}

	const [updated] = await db
		.update(instances)
		.set({
			trustLevel: 'banned',
			friendshipStatus: 'none'
		})
		.where(eq(instances.id, existing.id))
		.returning();

	await Promise.all([
		purgeRemoteProfilesForDomain(existing.domain).catch(() => {}),
		purgeRemoteFeedCache(existing.domain).catch(() => {}),
		purgeFederationMediaCache(existing.domain).catch(() => {}),
		db
			.delete(assetPacks)
			.where(eq(assetPacks.sourceDomain, existing.domain))
			.catch(() => {}),
		db
			.delete(stories)
			.where(eq(stories.sourceDomain, existing.domain))
			.catch(() => {}),
		db
			.delete(chats)
			.where(eq(chats.hostDomain, existing.domain))
			.catch(() => {})
	]);

	return updated as FederatedInstanceRecord;
}

/**
 * Débloque une instance précédemment bloquée.
 */
export async function unblockFederatedInstance(
	instanceId: string
): Promise<FederatedInstanceRecord> {
	const [updated] = await db
		.update(instances)
		.set({
			trustLevel: 'known',
			friendshipStatus: 'none'
		})
		.where(eq(instances.id, instanceId))
		.returning();

	if (!updated) throw new Error('Instance introuvable.');
	return updated as FederatedInstanceRecord;
}

/**
 * Vérifie une requête entrante `/api/federation/*` :
 * fédération locale active, émetteur non bloqué (et ami si `requireAlly`), vérification Ed25519
 * (avec fast-path via la clé publique déjà en base pour éviter un appel réseau inutile sur les lectures).
 */
export async function verifyIncomingFederationRequest(params: {
	request: Request;
	expectedPath: string;
	requireFederationEnabled?: boolean;
	requireAlly?: boolean;
	fetchImpl?: typeof fetch;
}): Promise<{
	senderDomain: string;
	manifest: InstanceManifest;
	payload: Record<string, unknown>;
}> {
	if (params.requireFederationEnabled !== false) {
		await assertLocalFederationEnabled();
	}
	const fetchImpl = params.fetchImpl ?? fetch;

	const rawSender = params.request.headers.get('x-sauce-instance');
	const timestamp = params.request.headers.get('x-sauce-timestamp');
	const signature = params.request.headers.get('x-sauce-signature');

	if (!rawSender || !timestamp || !signature) {
		throw new Error('En-têtes de signature de fédération manquants.');
	}

	const senderDomain = normalizeInstanceDomain(rawSender);

	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, senderDomain))
		.limit(1);

	if (existing?.trustLevel === 'banned') {
		throw new Error('Cette instance est bloquée.');
	}

	if (params.requireAlly && existing?.friendshipStatus !== 'accepted') {
		throw new Error('Accès réservé aux instances amies validées.');
	}

	const rawBody = params.request.method === 'GET' ? '' : await params.request.text();

	// Fast-path lecture (ex: directory / feed) : vérifie d'abord avec la clé publique déjà en base
	let manifest: InstanceManifest | null = null;
	if (params.requireAlly && existing?.publicKey) {
		const fastCheck = verifyFederationSignature({
			publicKeyPem: existing.publicKey,
			method: params.request.method,
			path: params.expectedPath,
			timestamp,
			signatureBase64: signature,
			rawBody
		});
		if (fastCheck.valid) {
			manifest = {
				domain: existing.domain,
				name: existing.displayName || existing.domain,
				description: existing.description || '',
				software: 'sauce-social',
				version: 'unknown',
				protocolVersion: existing.protocolVersion || '1.0',
				isPublic: true,
				federationEnabled: true,
				publicKey: existing.publicKey,
				fingerprint: ''
			};
		}
	}

	// Fallback / vérification complète via /.well-known (gère aussi la rotation de clé)
	if (!manifest) {
		const fetched = await fetchRemoteInstanceManifest(senderDomain, fetchImpl);
		const check = verifyFederationSignature({
			publicKeyPem: fetched.publicKey,
			method: params.request.method,
			path: params.expectedPath,
			timestamp,
			signatureBase64: signature,
			rawBody
		});

		if (!check.valid) {
			throw new Error(check.reason || 'Signature de fédération invalide.');
		}
		manifest = fetched;
	}

	let payload: Record<string, unknown>;
	try {
		payload = JSON.parse(rawBody || '{}') as Record<string, unknown>;
	} catch {
		throw new Error('Corps JSON invalide.');
	}

	return { senderDomain: manifest.domain, manifest, payload };
}

/**
 * Traite une demande d'amitié entrante vérifiée.
 */
export async function handleIncomingFriendRequest(
	manifest: InstanceManifest
): Promise<{ status: 'pending_in' | 'accepted' }> {
	if (!manifest.isPublic || !manifest.federationEnabled) {
		throw new Error("L'instance émettrice n'a pas activé la fédération publique.");
	}

	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, manifest.domain))
		.limit(1);

	// Si l'instance locale avait déjà envoyé une demande vers ce serveur, les deux veulent être amis -> accepté !
	if (existing?.friendshipStatus === 'pending_out' || existing?.friendshipStatus === 'accepted') {
		await upsertInstanceFromManifest(manifest, {
			trustLevel: 'ally',
			friendshipStatus: 'accepted',
			lastError: null
		});
		return { status: 'accepted' };
	}

	await upsertInstanceFromManifest(manifest, {
		trustLevel: existing?.trustLevel || 'known',
		friendshipStatus: 'pending_in',
		lastError: null
	});
	return { status: 'pending_in' };
}

/**
 * Traite une confirmation d'amitié entrante vérifiée (`friend-accept`).
 */
export async function handleIncomingFriendAccept(manifest: InstanceManifest): Promise<void> {
	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, manifest.domain))
		.limit(1);

	if (
		!existing ||
		(existing.friendshipStatus !== 'pending_out' && existing.friendshipStatus !== 'accepted')
	) {
		throw new Error("Aucune demande d'amitié sortante correspondante.");
	}

	await upsertInstanceFromManifest(manifest, {
		trustLevel: 'ally',
		friendshipStatus: 'accepted',
		lastError: null
	});
}

/**
 * Traite une révocation / refus d'amitié entrant vérifié (`friend-revoke`).
 */
export async function handleIncomingFriendRevoke(manifest: InstanceManifest): Promise<void> {
	const [existing] = await db
		.select()
		.from(instances)
		.where(eq(instances.domain, manifest.domain))
		.limit(1);

	if (!existing) return;

	await db
		.update(instances)
		.set({
			trustLevel: existing.trustLevel === 'banned' ? 'banned' : 'known',
			friendshipStatus: 'none',
			lastSeenAt: new Date()
		})
		.where(eq(instances.id, existing.id));
}
