/**
 * @module server/federation/accountMoveTokens
 * @description Signature, vérification et génération des jetons cryptographiques `MoveTargetToken` (Ed25519).
 */

import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { user as userTable } from '#lib/server/db/schema/index.ts';
import { parseFederatedHandle } from './actorResolver';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { buildInstanceBaseUrl } from './network';

const MOVE_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface MoveTargetTokenPayload {
	version: '1.0';
	fromHandle: string;
	toHandle: string;
	toDomain: string;
	toActorId: string;
	issuedAt: string;
	expiresAt: string;
}

/**
 * Signe un jeton de preuve de contrôle (`MoveTargetToken`) avec la clé privée Ed25519 d'une instance.
 */
export function signMoveTargetToken(
	payload: MoveTargetTokenPayload,
	privateKeyPem: string
): string {
	const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
	const signature = crypto
		.sign(null, Buffer.from(encodedPayload, 'utf8'), privateKeyPem)
		.toString('base64url');
	return `${encodedPayload}.${signature}`;
}

/**
 * Vérifie cryptographiquement un `MoveTargetToken` avec la clé publique Ed25519 de l'instance cible B.
 */
export function verifyMoveTargetToken(params: {
	token: string;
	publicKeyPem: string;
	expectedFromHandle: string;
	expectedToHandle: string;
	now?: number;
}): { ok: true; payload: MoveTargetTokenPayload } | { ok: false; error: string } {
	const parts = params.token.trim().split('.');
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		return { ok: false, error: 'Format de jeton de migration invalide.' };
	}

	const [encodedPayload, encodedSig] = parts;
	let validSig: boolean;
	try {
		validSig = crypto.verify(
			null,
			Buffer.from(encodedPayload, 'utf8'),
			params.publicKeyPem,
			Buffer.from(encodedSig, 'base64url')
		);
	} catch {
		validSig = false;
	}

	if (!validSig) {
		return { ok: false, error: 'Signature cryptographique du jeton invalide.' };
	}

	let payload: MoveTargetTokenPayload;
	try {
		payload = JSON.parse(
			Buffer.from(encodedPayload, 'base64url').toString('utf8')
		) as MoveTargetTokenPayload;
	} catch {
		return { ok: false, error: 'Contenu du jeton illisible.' };
	}

	if (payload.version !== '1.0') {
		return { ok: false, error: 'Version de jeton non supportée.' };
	}

	const nowMs = params.now ?? Date.now();
	const expiresMs = Date.parse(payload.expiresAt);
	if (!Number.isFinite(expiresMs) || expiresMs < nowMs) {
		return { ok: false, error: 'Ce jeton de migration a expiré (validité 30 minutes).' };
	}

	if (
		payload.fromHandle !== '*' &&
		payload.fromHandle.toLowerCase() !== params.expectedFromHandle.toLowerCase()
	) {
		return {
			ok: false,
			error: `Ce jeton a été émis pour "${payload.fromHandle}" et non pour "${params.expectedFromHandle}".`
		};
	}

	if (payload.toHandle.toLowerCase() !== params.expectedToHandle.toLowerCase()) {
		return {
			ok: false,
			error: `Ce jeton cible "${payload.toHandle}" et non "${params.expectedToHandle}".`
		};
	}

	return { ok: true, payload };
}

/**
 * Extrait de manière non vérifiée le payload d'un `MoveTargetToken` (la signature est toujours vérifiée ensuite).
 */
export function peekMoveTargetTokenPayload(token: string): MoveTargetTokenPayload | null {
	const parts = token.trim().split('.');
	if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
	try {
		return JSON.parse(
			Buffer.from(parts[0], 'base64url').toString('utf8')
		) as MoveTargetTokenPayload;
	} catch {
		return null;
	}
}

/**
 * Étape 1 (sur la NOUVELLE instance B) :
 * Déclare l'ancien compte autorisé (`authorizedMoveFromHandle`, ou `*` si généré sans handle)
 * et génère un `MoveTargetToken` signé Ed25519 (validité 30 minutes).
 */
export async function createMoveTargetTokenForUser(params: {
	userId: string;
	fromHandle?: string;
	fallbackOrigin?: string;
}): Promise<{ token: string; payload: MoveTargetTokenPayload }> {
	const rawFrom = (params.fromHandle || '').trim();
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, params.userId),
		columns: { id: true, username: true, isRemote: true }
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	let normalizedFrom = '*';
	if (rawFrom) {
		const parsed = parseFederatedHandle(rawFrom);
		if (!parsed) {
			throw new Error('Handle source invalide (attendu : pseudo@ancienne-instance.tld).');
		}
		if (parsed.domain === localDomain) {
			throw new Error("L'ancien compte doit provenir d'une autre instance.");
		}
		normalizedFrom = `${parsed.username}@${parsed.domain}`.toLowerCase();
	}

	const normalizedTo = `${currentUser.username}@${localDomain}`.toLowerCase();
	const toActorId = `${buildInstanceBaseUrl(localDomain)}/actors/${currentUser.id}`;

	await db
		.update(userTable)
		.set({ authorizedMoveFromHandle: normalizedFrom })
		.where(eq(userTable.id, currentUser.id));

	const identity = await getOrCreateInstanceIdentity();
	const now = Date.now();
	const payload: MoveTargetTokenPayload = {
		version: '1.0',
		fromHandle: normalizedFrom,
		toHandle: normalizedTo,
		toDomain: localDomain,
		toActorId,
		issuedAt: new Date(now).toISOString(),
		expiresAt: new Date(now + MOVE_TOKEN_TTL_MS).toISOString()
	};

	const token = signMoveTargetToken(payload, identity.privateKeyPem);
	return { token, payload };
}

/**
 * Pré-vérification avant migration (sur l'ANCIENNE instance A) :
 * Indique si la redirection fédérée est possible, combien d'abonnés seront basculés,
 * et quels abonnés sont exclus car situés sur des instances bannies.
 */
