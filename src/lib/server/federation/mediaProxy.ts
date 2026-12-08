/**
 * @module server/federation/mediaProxy
 * @description Proxy HTTP sécurisé et cache disque LRU à quota strict pour les médias des instances amies.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { instances } from '$lib/server/db/schema';
import { getFederationCacheConfig } from './cacheConfig';
import { assertSafeRemoteDomain, buildInstanceBaseUrl, normalizeInstanceDomain } from './network';
import type { FederationMediaCacheStats } from './types';

const MAX_SINGLE_CACHED_FILE_BYTES = 20 * 1024 * 1024; // 20 Mo max par fichier mis en cache disque

export function getDefaultFederationMediaCacheDir(): string {
	const baseDataFolder = env.HOST_DATA_PATH || 'data';
	return path.resolve(baseDataFolder, 'federation_cache');
}

interface CachedFileEntry {
	binPath: string;
	metaPath: string;
	size: number;
	atimeMs: number;
	mtimeMs: number;
}

/**
 * Valide qu'un chemin média distant est sûr (pas de path traversal, préfixe `/media/` ou `/uploads/`).
 */
export function assertSafeRemoteMediaPath(rawPath: string): string {
	const trimmed = rawPath.trim();
	if (!trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
		throw new Error('Chemin média distant invalide.');
	}
	if (!trimmed.startsWith('/media/') && !trimmed.startsWith('/uploads/')) {
		throw new Error('Seuls les chemins /media/ et /uploads/ sont autorisés.');
	}
	return trimmed;
}

function getCacheFilePaths(cacheDir: string, domain: string, mediaPath: string) {
	const safeDomainDir = domain.replace(/[^a-z0-9.-]/gi, '_');
	const hash = crypto.createHash('sha256').update(`${domain}:${mediaPath}`).digest('hex');
	const dir = path.join(cacheDir, safeDomainDir);
	return {
		dir,
		binPath: path.join(dir, `${hash}.bin`),
		metaPath: path.join(dir, `${hash}.meta.json`)
	};
}

async function listCachedEntries(cacheDir: string): Promise<CachedFileEntry[]> {
	const entries: CachedFileEntry[] = [];
	let domainDirs: string[] = [];
	try {
		domainDirs = await fs.readdir(cacheDir);
	} catch {
		return entries;
	}

	for (const sub of domainDirs) {
		const subPath = path.join(cacheDir, sub);
		let files: string[] = [];
		try {
			files = await fs.readdir(subPath);
		} catch {
			continue;
		}
		for (const file of files) {
			if (!file.endsWith('.bin')) continue;
			const binPath = path.join(subPath, file);
			const metaPath = binPath.replace(/\.bin$/, '.meta.json');
			try {
				const stat = await fs.stat(binPath);
				entries.push({
					binPath,
					metaPath,
					size: stat.size,
					atimeMs: stat.atimeMs || stat.mtimeMs,
					mtimeMs: stat.mtimeMs
				});
			} catch {
				// Fichier déjà supprimé en parallèle
			}
		}
	}

	return entries;
}

/**
 * Purge les fichiers expirés puis évince les fichiers les moins récemment utilisés (LRU)
 * tant que la taille totale dépasse `maxBytes`.
 */
export async function evictMediaCacheIfNeeded(params: {
	cacheDir?: string;
	maxBytes: number;
	ttlMs: number;
	nowMs?: number;
}): Promise<{ evictedCount: number; remainingBytes: number }> {
	const cacheDir = params.cacheDir ?? getDefaultFederationMediaCacheDir();
	const nowMs = params.nowMs ?? Date.now();
	const entries = await listCachedEntries(cacheDir);

	let evictedCount = 0;
	const validEntries: CachedFileEntry[] = [];

	// 1. Supprimer les fichiers expirés (TTL)
	for (const entry of entries) {
		if (nowMs - entry.mtimeMs > params.ttlMs) {
			await fs.unlink(entry.binPath).catch(() => {});
			await fs.unlink(entry.metaPath).catch(() => {});
			evictedCount++;
		} else {
			validEntries.push(entry);
		}
	}

	let totalBytes = validEntries.reduce((acc, e) => acc + e.size, 0);
	if (totalBytes <= params.maxBytes) {
		return { evictedCount, remainingBytes: totalBytes };
	}

	// 2. Éviction LRU (les plus anciens accès en premier)
	validEntries.sort((a, b) => a.atimeMs - b.atimeMs);
	for (const entry of validEntries) {
		if (totalBytes <= params.maxBytes) break;
		await fs.unlink(entry.binPath).catch(() => {});
		await fs.unlink(entry.metaPath).catch(() => {});
		totalBytes -= entry.size;
		evictedCount++;
	}

	return { evictedCount, remainingBytes: Math.max(0, totalBytes) };
}

/**
 * Retourne les statistiques d'occupation disque du cache médias inter-instances.
 */
export async function getFederationMediaCacheStats(options?: {
	cacheDir?: string;
	maxBytes?: number;
}): Promise<FederationMediaCacheStats> {
	const cacheDir = options?.cacheDir ?? getDefaultFederationMediaCacheDir();
	const maxBytes = options?.maxBytes ?? (await getFederationCacheConfig()).mediaCacheMaxBytes;
	const entries = await listCachedEntries(cacheDir);
	const totalBytes = entries.reduce((acc, e) => acc + e.size, 0);
	const usagePercent = maxBytes > 0 ? Math.min(100, Math.round((totalBytes / maxBytes) * 100)) : 0;

	return {
		totalBytes,
		fileCount: entries.length,
		maxBytes,
		usagePercent
	};
}

/**
 * Vide le cache disque des médias distants (globalement ou pour un domaine précis).
 */
export async function purgeFederationMediaCache(
	rawDomain?: string,
	options?: { cacheDir?: string }
): Promise<void> {
	const cacheDir = options?.cacheDir ?? getDefaultFederationMediaCacheDir();
	if (rawDomain) {
		const domain = normalizeInstanceDomain(rawDomain);
		const safeDomainDir = domain.replace(/[^a-z0-9.-]/gi, '_');
		await fs.rm(path.join(cacheDir, safeDomainDir), { recursive: true, force: true });
		return;
	}
	await fs.rm(cacheDir, { recursive: true, force: true });
}

/**
 * Proxyfie (et met en cache disque selon `mediaCacheMaxBytes`) un média hébergé sur une instance amie.
 */
export async function proxyFederatedMedia(params: {
	rawDomain: string;
	rawPath: string;
	rangeHeader?: string | null;
	fetchImpl?: typeof fetch;
	cacheDir?: string;
}): Promise<Response> {
	const domain = normalizeInstanceDomain(params.rawDomain);
	const mediaPath = assertSafeRemoteMediaPath(params.rawPath);

	const [instanceRow] = await db
		.select({
			trustLevel: instances.trustLevel,
			friendshipStatus: instances.friendshipStatus
		})
		.from(instances)
		.where(eq(instances.domain, domain))
		.limit(1);

	if (
		!instanceRow ||
		instanceRow.trustLevel === 'banned' ||
		instanceRow.friendshipStatus !== 'accepted'
	) {
		return new Response('Instance non autorisée.', { status: 403 });
	}

	await assertSafeRemoteDomain(domain);
	const config = await getFederationCacheConfig();
	const cacheDir = params.cacheDir ?? getDefaultFederationMediaCacheDir();
	const ttlMs = config.mediaCacheTtlHours * 3600 * 1000;
	const useDiskCache = config.mediaCacheMaxBytes > 0 && !params.rangeHeader;

	const { dir, binPath, metaPath } = getCacheFilePaths(cacheDir, domain, mediaPath);

	// 1. Vérification cache disque (HIT)
	if (useDiskCache) {
		try {
			const [stat, metaRaw] = await Promise.all([fs.stat(binPath), fs.readFile(metaPath, 'utf8')]);
			if (Date.now() - stat.mtimeMs <= ttlMs) {
				const meta = JSON.parse(metaRaw) as { contentType: string };
				const buffer = await fs.readFile(binPath);
				// Met à jour l'atime pour le LRU (best-effort)
				const now = new Date();
				fs.utimes(binPath, now, stat.mtime).catch(() => {});

				return new Response(buffer, {
					status: 200,
					headers: {
						'Content-Type': meta.contentType || 'application/octet-stream',
						'Cache-Control': 'public, max-age=3600',
						'X-Federation-Cache': 'HIT'
					}
				});
			}
		} catch {
			// Cache MISS
		}
	}

	// 2. Requête sortante sécurisée vers l'instance d'origine
	const fetchImpl = params.fetchImpl ?? fetch;
	const upstreamUrl = `${buildInstanceBaseUrl(domain)}${mediaPath}`;
	const reqHeaders: Record<string, string> = {};
	if (params.rangeHeader) {
		reqHeaders.Range = params.rangeHeader;
	}

	const upstream = await fetchImpl(upstreamUrl, {
		method: 'GET',
		headers: reqHeaders,
		redirect: 'error',
		signal: AbortSignal.timeout(Math.max(config.remoteFetchTimeoutMs, 10000))
	});

	if (!upstream.ok && upstream.status !== 206) {
		return new Response('Média distant indisponible.', { status: upstream.status });
	}

	const contentType = upstream.headers.get('content-type') || '';
	if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
		return new Response('Type de média distant non autorisé.', { status: 415 });
	}

	const maxCacheableSize = Math.min(MAX_SINGLE_CACHED_FILE_BYTES, config.mediaCacheMaxBytes);
	const rawContentLength = upstream.headers.get('content-length');
	const declaredLength = rawContentLength ? Number(rawContentLength) : null;
	const tooLargeToBuffer =
		contentType.startsWith('video/') ||
		(declaredLength !== null &&
			Number.isFinite(declaredLength) &&
			declaredLength > maxCacheableSize);

	// Streaming pur si quota disque = 0, requête Range, vidéo ou fichier trop volumineux
	if (!useDiskCache || upstream.status === 206 || tooLargeToBuffer) {
		const resHeaders = new Headers({
			'Content-Type': contentType,
			'Cache-Control': 'public, max-age=3600',
			'X-Federation-Cache': 'BYPASS'
		});
		const contentRange = upstream.headers.get('content-range');
		const contentLength = upstream.headers.get('content-length');
		const acceptRanges = upstream.headers.get('accept-ranges');
		if (contentRange) resHeaders.set('Content-Range', contentRange);
		if (contentLength) resHeaders.set('Content-Length', contentLength);
		if (acceptRanges) resHeaders.set('Accept-Ranges', acceptRanges);

		return new Response(upstream.body, {
			status: upstream.status,
			headers: resHeaders
		});
	}

	// 3. Mise en cache disque + éviction LRU selon quota
	const arrayBuf = await upstream.arrayBuffer();
	const buffer = Buffer.from(arrayBuf);

	if (buffer.byteLength <= maxCacheableSize) {
		try {
			await fs.mkdir(dir, { recursive: true });
			await fs.writeFile(binPath, buffer);
			await fs.writeFile(metaPath, JSON.stringify({ contentType }), 'utf8');
			// Éviction LRU en arrière-plan
			evictMediaCacheIfNeeded({
				cacheDir,
				maxBytes: config.mediaCacheMaxBytes,
				ttlMs
			}).catch(() => {});
		} catch {
			// Ne jamais bloquer la réponse si l'écriture cache échoue
		}
	}

	return new Response(buffer, {
		status: 200,
		headers: {
			'Content-Type': contentType,
			'Cache-Control': 'public, max-age=3600',
			'X-Federation-Cache': 'MISS'
		}
	});
}
