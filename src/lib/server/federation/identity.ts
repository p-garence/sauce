/**
 * @module server/federation/identity
 * @description Gestion de l'identité cryptographique locale (Ed25519) et génération du manifeste `/.well-known/sauce-instance.json`.
 */

import { eq } from 'drizzle-orm';
import { PUBLIC_ORIGIN, BETTER_AUTH_URL, ORIGIN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { instanceIdentity } from '#lib/server/db/schema/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getCurrentVersionInfo } from '#lib/server/instance/updates.ts';
import { computeKeyFingerprint, generateInstanceKeyPair, type Ed25519KeyPair } from './crypto';
import { normalizeInstanceDomain } from './network';
import {
	FEDERATION_PROTOCOL_VERSION,
	FEDERATION_SOFTWARE_NAME,
	type InstanceManifest
} from './types';

let cachedIdentity: (Ed25519KeyPair & { fingerprint: string }) | null = null;

/**
 * Résout le domaine canonique de l'instance locale depuis les variables d'environnement ou l'URL courante.
 */
export function getLocalInstanceDomain(fallbackOrigin?: string): string {
	const raw = PUBLIC_ORIGIN || BETTER_AUTH_URL || ORIGIN || fallbackOrigin || 'localhost:5173';

	try {
		return normalizeInstanceDomain(raw);
	} catch {
		return 'localhost:5173';
	}
}

/**
 * Charge la paire de clés Ed25519 de l'instance depuis la base, ou la génère et la persiste au premier appel.
 */
export async function getOrCreateInstanceIdentity(): Promise<
	Ed25519KeyPair & { fingerprint: string }
> {
	if (cachedIdentity) return cachedIdentity;

	const existing = await db.query.instanceIdentity.findFirst({
		where: eq(instanceIdentity.id, 'default')
	});

	if (existing) {
		cachedIdentity = {
			publicKeyPem: existing.publicKeyPem,
			privateKeyPem: existing.privateKeyPem,
			fingerprint: computeKeyFingerprint(existing.publicKeyPem)
		};
		return cachedIdentity;
	}

	const generated = generateInstanceKeyPair();
	await db
		.insert(instanceIdentity)
		.values({
			id: 'default',
			publicKeyPem: generated.publicKeyPem,
			privateKeyPem: generated.privateKeyPem
		})
		.onConflictDoNothing();

	const persisted = await db.query.instanceIdentity.findFirst({
		where: eq(instanceIdentity.id, 'default')
	});

	const finalPair = persisted
		? { publicKeyPem: persisted.publicKeyPem, privateKeyPem: persisted.privateKeyPem }
		: generated;

	cachedIdentity = {
		...finalPair,
		fingerprint: computeKeyFingerprint(finalPair.publicKeyPem)
	};
	return cachedIdentity;
}

/**
 * Construit le manifeste public de l'instance locale (`/.well-known/sauce-instance.json`).
 */
export async function getLocalInstanceManifest(fallbackOrigin?: string): Promise<InstanceManifest> {
	const [settings, identity] = await Promise.all([
		getInstanceSettings(),
		getOrCreateInstanceIdentity()
	]);

	const isPublic = settings.privacySettings.isPublicInstance !== false;
	const federationEnabled = isPublic && Boolean(settings.federationSettings?.enabled);

	return {
		domain: getLocalInstanceDomain(fallbackOrigin),
		name: settings.generalSettings.instanceName || 'Sauce et Ail',
		description: settings.generalSettings.instanceDescription || '',
		software: FEDERATION_SOFTWARE_NAME,
		version: getCurrentVersionInfo().version,
		protocolVersion: FEDERATION_PROTOCOL_VERSION,
		isPublic,
		federationEnabled,
		publicKey: identity.publicKeyPem,
		fingerprint: identity.fingerprint
	};
}
