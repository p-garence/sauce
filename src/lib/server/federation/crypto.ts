/**
 * @module server/federation/crypto
 * @description Primitives cryptographiques Ed25519 pour l'identité d'instance et les signatures HTTP serveur-à-serveur.
 */

import crypto from 'node:crypto';
import type { SignedFederationHeaders } from './types';

export const MAX_SIGNATURE_AGE_MS = 5 * 60 * 1000; // 5 minutes (anti-rejeu)

export interface Ed25519KeyPair {
	publicKeyPem: string;
	privateKeyPem: string;
}

/**
 * Génère une nouvelle paire de clés Ed25519 au format PEM (SPKI / PKCS8).
 */
export function generateInstanceKeyPair(): Ed25519KeyPair {
	const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
	});

	return {
		publicKeyPem: publicKey,
		privateKeyPem: privateKey
	};
}

/**
 * Calcule une empreinte SHA-256 courte et lisible d'une clé publique PEM (ex: `A1B2:C3D4:E5F6:...`).
 */
export function computeKeyFingerprint(publicKeyPem: string): string {
	const digest = crypto
		.createHash('sha256')
		.update(publicKeyPem.trim())
		.digest('hex')
		.toUpperCase();
	return digest
		.slice(0, 32)
		.match(/.{1,4}/g)!
		.join(':');
}

/**
 * Construit la chaîne canonique signée pour une requête HTTP de fédération.
 */
export function buildSigningPayload(params: {
	method: string;
	path: string;
	timestamp: string;
	rawBody: string;
}): string {
	const bodyHash = crypto.createHash('sha256').update(params.rawBody, 'utf8').digest('hex');
	return `${params.method.toUpperCase()}\n${params.path}\n${params.timestamp}\n${bodyHash}`;
}

/**
 * Signe une requête HTTP sortante avec la clé privée Ed25519 de l'instance locale.
 */
export function signFederationRequest(params: {
	senderDomain: string;
	privateKeyPem: string;
	method: string;
	path: string;
	rawBody: string;
	timestamp?: string;
}): SignedFederationHeaders {
	const timestamp = params.timestamp ?? new Date().toISOString();
	const payload = buildSigningPayload({
		method: params.method,
		path: params.path,
		timestamp,
		rawBody: params.rawBody
	});

	const signature = crypto
		.sign(null, Buffer.from(payload, 'utf8'), params.privateKeyPem)
		.toString('base64');

	return {
		'x-sauce-instance': params.senderDomain,
		'x-sauce-timestamp': timestamp,
		'x-sauce-signature': signature
	};
}

/**
 * Vérifie la signature Ed25519 et la fraîcheur d'horodatage (±5 min) d'une requête entrante.
 */
export function verifyFederationSignature(params: {
	publicKeyPem: string;
	method: string;
	path: string;
	timestamp: string | null;
	signatureBase64: string | null;
	rawBody: string;
	nowMs?: number;
}): { valid: boolean; reason?: string } {
	const { publicKeyPem, method, path, timestamp, signatureBase64, rawBody } = params;
	if (!timestamp || !signatureBase64 || !publicKeyPem) {
		return { valid: false, reason: 'En-têtes de signature manquants.' };
	}

	const parsedTime = Date.parse(timestamp);
	if (!Number.isFinite(parsedTime)) {
		return { valid: false, reason: 'Horodatage de signature invalide.' };
	}

	const nowMs = params.nowMs ?? Date.now();
	if (Math.abs(nowMs - parsedTime) > MAX_SIGNATURE_AGE_MS) {
		return { valid: false, reason: 'Signature expirée (hors fenêtre de 5 minutes).' };
	}

	try {
		const payload = buildSigningPayload({ method, path, timestamp, rawBody });
		const sigBuffer = Buffer.from(signatureBase64, 'base64');
		const ok = crypto.verify(null, Buffer.from(payload, 'utf8'), publicKeyPem, sigBuffer);
		return ok ? { valid: true } : { valid: false, reason: 'Signature cryptographique invalide.' };
	} catch {
		return { valid: false, reason: 'Clé publique ou format de signature invalide.' };
	}
}
