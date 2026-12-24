/**
 * @module server/federation/network
 * @description Normalisation de domaines, protection SSRF et client HTTP signé pour la communication entre instances.
 */

import dns from 'node:dns/promises';
import net from 'node:net';
import { FEDERATION_ALLOW_LOCAL } from '$app/env/private';
import type { InstanceManifest } from './types';
import { signFederationRequest } from './crypto';

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Indique si la fédération vers des adresses locales (`localhost` / HTTP) est autorisée (dev/tests).
 */
export function isLocalFederationAllowed(): boolean {
	return FEDERATION_ALLOW_LOCAL === 'true';
}

/**
 * Normalise un domaine d'instance (retire le protocole, le chemin et les espaces, passe en minuscules).
 * Conserve un éventuel port explicite (utile en dev local, ex: `localhost:5174`).
 */
export function normalizeInstanceDomain(raw: string): string {
	const cleaned = raw
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.replace(/\/.*$/, '')
		.replace(/\.$/, '');

	if (!cleaned || /\s/.test(cleaned) || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(cleaned)) {
		throw new Error('Nom de domaine invalide.');
	}

	return cleaned;
}

/**
 * Vérifie si une adresse IP (v4 ou v6) appartient à une plage privée, locale ou réservée (anti-SSRF).
 */
export function isPrivateIpAddress(ip: string): boolean {
	if (net.isIPv4(ip)) {
		const parts = ip.split('.').map(Number);
		if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
		const [a, b] = parts;
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 169 && b === 254) return true; // link-local / metadata cloud
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
		if (a >= 224) return true; // multicast / reserved
		return false;
	}

	if (net.isIPv6(ip)) {
		const lower = ip.toLowerCase();
		if (lower === '::1' || lower === '::') return true;
		if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
		if (lower.startsWith('fe80:')) return true; // link-local
		if (lower.startsWith('::ffff:')) {
			return isPrivateIpAddress(lower.slice(7));
		}
		return false;
	}

	return true;
}

/**
 * Valide qu'un domaine distant ne cible pas une ressource locale/privée (protection SSRF),
 * sauf si `FEDERATION_ALLOW_LOCAL=true` est activé pour le développement local.
 */
export async function assertSafeRemoteDomain(
	domain: string,
	options?: { allowLocal?: boolean }
): Promise<void> {
	const allowLocal = options?.allowLocal ?? isLocalFederationAllowed();
	const hostOnly = domain.split(':')[0];

	if (!allowLocal) {
		if (
			hostOnly === 'localhost' ||
			hostOnly.endsWith('.localhost') ||
			hostOnly.endsWith('.local') ||
			hostOnly.endsWith('.internal')
		) {
			throw new Error('Les domaines locaux sont bloqués par la protection SSRF.');
		}

		if (net.isIP(hostOnly)) {
			if (isPrivateIpAddress(hostOnly)) {
				throw new Error('Les adresses IP privées sont bloquées par la protection SSRF.');
			}
			return;
		}

		let records: Array<{ address: string }>;
		try {
			records = await dns.lookup(hostOnly, { all: true });
		} catch {
			throw new Error(`Impossible de résoudre le domaine "${domain}".`);
		}

		if (records.length === 0 || records.some((r) => isPrivateIpAddress(r.address))) {
			throw new Error(
				`Le domaine "${domain}" résout vers une adresse privée bloquée par la protection SSRF.`
			);
		}
	}
}

/**
 * Construit l'URL de base d'une instance distante (`http://` autorisé uniquement pour les domaines locaux en dev).
 */
export function buildInstanceBaseUrl(domain: string): string {
	const hostOnly = domain.split(':')[0];
	const isLocalHost =
		hostOnly === 'localhost' ||
		hostOnly.endsWith('.localhost') ||
		hostOnly.endsWith('.local') ||
		hostOnly.endsWith('.internal') ||
		(net.isIP(hostOnly) !== 0 && isPrivateIpAddress(hostOnly));
	const scheme = isLocalFederationAllowed() && isLocalHost ? 'http' : 'https';
	return `${scheme}://${domain}`;
}

/**
 * Récupère et valide le manifeste `/.well-known/sauce-instance.json` d'une instance distante.
 */
export async function fetchRemoteInstanceManifest(
	rawDomain: string,
	fetchImpl: typeof fetch = fetch
): Promise<InstanceManifest> {
	const domain = normalizeInstanceDomain(rawDomain);
	await assertSafeRemoteDomain(domain);

	const url = `${buildInstanceBaseUrl(domain)}/.well-known/sauce-instance.json`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: { Accept: 'application/json' },
		redirect: 'error',
		signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
	});

	if (!res.ok) {
		throw new Error(`Le serveur "${domain}" a répondu HTTP ${res.status}.`);
	}

	const data = (await res.json()) as Partial<InstanceManifest>;

	if (
		!data ||
		data.software !== 'sauce-social' ||
		typeof data.publicKey !== 'string' ||
		!data.publicKey.includes('BEGIN PUBLIC KEY')
	) {
		throw new Error(`Manifeste Sauce invalide retourné par "${domain}".`);
	}

	// Toujours lier le manifeste au domaine réellement interrogé (évite l'usurpation de domaine
	// et les doublons en base si l'instance distante a un ORIGIN mal configuré).
	return {
		domain,
		name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : domain,
		description: typeof data.description === 'string' ? data.description.trim() : '',
		software: data.software,
		version: typeof data.version === 'string' ? data.version : 'unknown',
		protocolVersion: typeof data.protocolVersion === 'string' ? data.protocolVersion : '1.0',
		isPublic: Boolean(data.isPublic),
		federationEnabled: Boolean(data.federationEnabled),
		publicKey: data.publicKey,
		fingerprint: typeof data.fingerprint === 'string' ? data.fingerprint : ''
	};
}

/**
 * Envoie une requête POST signée Ed25519 vers un endpoint `/api/federation/...` d'une instance distante.
 */
export async function sendSignedFederationPost(params: {
	targetDomain: string;
	path: string;
	payload: Record<string, unknown>;
	senderDomain: string;
	privateKeyPem: string;
	timeoutMs?: number;
	fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
	const domain = normalizeInstanceDomain(params.targetDomain);
	await assertSafeRemoteDomain(domain);

	const rawBody = JSON.stringify(params.payload);
	const headers = signFederationRequest({
		senderDomain: params.senderDomain,
		privateKeyPem: params.privateKeyPem,
		method: 'POST',
		path: params.path,
		rawBody
	});

	const fetchImpl = params.fetchImpl ?? fetch;
	const url = `${buildInstanceBaseUrl(domain)}${params.path}`;
	const res = await fetchImpl(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json',
			...headers
		},
		body: rawBody,
		redirect: 'error',
		signal: AbortSignal.timeout(params.timeoutMs ?? DEFAULT_TIMEOUT_MS)
	});

	let body: Record<string, unknown> = {};
	try {
		body = (await res.json()) as Record<string, unknown>;
	} catch {
		// Corps non JSON
	}

	return { ok: res.ok, status: res.status, body };
}

/**
 * Envoie une requête GET signée Ed25519 vers un endpoint `/api/federation/...` d'une instance distante.
 * `pathWithQuery` doit inclure le chemin et l'éventuelle query string (ex: `/api/federation/feed?limit=20`).
 */
export async function sendSignedFederationGet<T = Record<string, unknown>>(params: {
	targetDomain: string;
	pathWithQuery: string;
	senderDomain: string;
	privateKeyPem: string;
	timeoutMs?: number;
	fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status: number; body: T | null }> {
	const domain = normalizeInstanceDomain(params.targetDomain);
	await assertSafeRemoteDomain(domain);

	const headers = signFederationRequest({
		senderDomain: params.senderDomain,
		privateKeyPem: params.privateKeyPem,
		method: 'GET',
		path: params.pathWithQuery,
		rawBody: ''
	});

	const fetchImpl = params.fetchImpl ?? fetch;
	const url = `${buildInstanceBaseUrl(domain)}${params.pathWithQuery}`;
	const res = await fetchImpl(url, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			...headers
		},
		redirect: 'error',
		signal: AbortSignal.timeout(params.timeoutMs ?? DEFAULT_TIMEOUT_MS)
	});

	let body: T | null = null;
	try {
		body = (await res.json()) as T;
	} catch {
		// Corps non JSON
	}

	return { ok: res.ok, status: res.status, body };
}

/**
 * Réécrit un chemin média relatif provenant d'une instance distante vers le proxy/cache local `/api/federation/media`.
 */
export function buildFederationMediaProxyUrl(
	domain: string,
	rawPath: string | null | undefined
): string | null {
	if (!rawPath || typeof rawPath !== 'string') return null;
	const trimmed = rawPath.trim();
	if (!trimmed) return null;

	// Normalise en chemin relatif commençant par /
	let normalizedPath = trimmed;
	if (/^https?:\/\//i.test(trimmed)) {
		try {
			const parsed = new URL(trimmed);
			normalizedPath = parsed.pathname;
		} catch {
			return null;
		}
	}
	if (!normalizedPath.startsWith('/')) {
		normalizedPath = `/${normalizedPath}`;
	}

	const params = new URLSearchParams({
		domain: normalizeInstanceDomain(domain),
		path: normalizedPath
	});
	return `/api/federation/media?${params.toString()}`;
}
