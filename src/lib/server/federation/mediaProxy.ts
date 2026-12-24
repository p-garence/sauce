/**
 * @module server/federation/mediaProxy
 * @description Proxy HTTP sécurisé et cache disque LRU à quota strict pour les médias des instances amies.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, or, sql } from 'drizzle-orm';
import { HOST_DATA_PATH } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import {
	chatParticipants,
	instances,
	messages,
	posts,
	stories
} from '#lib/server/db/schema/index.ts';
import { canSeePostSql, canSeeStorySql } from '#lib/server/permissions/index.ts';
import { getFederationCacheConfig } from './cacheConfig';
import { signFederationRequest } from './crypto';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import {
	assertSafeRemoteDomain,
	buildFederationMediaProxyUrl,
	buildInstanceBaseUrl,
	normalizeInstanceDomain
} from './network';
import type { FederationMediaCacheStats } from './types';

const MAX_SINGLE_CACHED_FILE_BYTES = 20 * 1024 * 1024; // 20 Mo max par fichier mis en cache disque

const EXTRA_ALLOWED_PROXY_MIMES = new Set([
	'application/pdf',
	'text/plain',
	'application/octet-stream',
	'application/zip',
	'font/woff2',
	'font/ttf',
	'font/otf'
]);

function isAllowedFederatedProxyContentType(rawContentType: string): boolean {
	const mime = rawContentType.split(';')[0]?.trim().toLowerCase() || '';
	if (!mime || mime === 'image/svg+xml' || mime === 'text/html') return false;
	if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/')) {
		return true;
	}
	return EXTRA_ALLOWED_PROXY_MIMES.has(mime);
}

function shouldForceAttachmentHeader(rawContentType: string): boolean {
	const mime = rawContentType.split(';')[0]?.trim().toLowerCase() || '';

	return (
		!mime.startsWith('image/') &&
		!mime.startsWith('video/') &&
		!mime.startsWith('audio/') &&
		!mime.startsWith('font/')
	);
}

/**
 * Retourne le répertoire disque par défaut utilisé pour le cache des médias fédérés.
 */
export function getDefaultFederationMediaCacheDir(): string {
	const baseDataFolder = HOST_DATA_PATH || 'data';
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
	let domainDirs: string[];
	try {
		domainDirs = await fs.readdir(cacheDir);
	} catch {
		return entries;
	}

	for (const sub of domainDirs) {
		const subPath = path.join(cacheDir, sub);
		let files: string[];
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
 * Proxyfie (et met en cache disque selon `mediaCacheMaxBytes`) un média hébergé sur une instance distante connue non bannie.
 * Vérifie les permissions locales si le média est rattaché à un post matérialisé restreint (`followers` / profil privé)
 * et signe la requête sortante Ed25519 pour authentifier l'instance auprès du serveur source.
 */
export async function proxyFederatedMedia(params: {
	rawDomain: string;
	rawPath: string;
	viewerId?: string | null;
	fallbackOrigin?: string;
	rangeHeader?: string | null;
	fetchImpl?: typeof fetch;
	cacheDir?: string;
}): Promise<Response> {
	const domain = normalizeInstanceDomain(params.rawDomain);
	const mediaPath = assertSafeRemoteMediaPath(params.rawPath);

	const [instanceRow] = await db
		.select({
			trustLevel: instances.trustLevel
		})
		.from(instances)
		.where(eq(instances.domain, domain))
		.limit(1);

	if (!instanceRow || instanceRow.trustLevel === 'banned') {
		return new Response('Instance non autorisée.', { status: 403 });
	}

	// Contrôle d'accès local : si ce média appartient à un message de chat, une story restreinte
	// ou un post matérialisé restreint, exiger les droits du spectateur local et forcer un Cache-Control privé.
	let cacheControl = 'public, max-age=3600';
	const proxiedUrl = buildFederationMediaProxyUrl(domain, mediaPath);
	if (proxiedUrl) {
		const [chatMsg] = await db
			.select({ chatId: messages.chatId })
			.from(messages)
			.where(eq(messages.mediaUrl, proxiedUrl))
			.limit(1);

		if (chatMsg) {
			cacheControl = 'private, max-age=300';
			if (!params.viewerId) {
				return new Response('Authentification requise pour voir cette pièce jointe.', {
					status: 401
				});
			}
			const participant = await db.query.chatParticipants.findFirst({
				where: and(
					eq(chatParticipants.chatId, chatMsg.chatId),
					eq(chatParticipants.userId, params.viewerId)
				),
				columns: { userId: true }
			});
			if (!participant) {
				return new Response("Vous n'avez pas accès à cette pièce jointe.", { status: 403 });
			}
		}

		const [parentStory] = await db
			.select({ id: stories.id })
			.from(stories)
			.where(and(eq(stories.sourceDomain, domain), eq(stories.mediaUrl, proxiedUrl)))
			.limit(1);

		if (parentStory) {
			const [publicStory] = await db
				.select({ id: stories.id })
				.from(stories)
				.where(and(eq(stories.id, parentStory.id), canSeeStorySql(null)))
				.limit(1);

			if (!publicStory) {
				cacheControl = 'private, max-age=300';
				if (!params.viewerId) {
					return new Response('Authentification requise pour voir cette story.', { status: 401 });
				}
				const [viewerAllowedStory] = await db
					.select({ id: stories.id })
					.from(stories)
					.where(and(eq(stories.id, parentStory.id), canSeeStorySql(params.viewerId)))
					.limit(1);
				if (!viewerAllowedStory) {
					return new Response("Vous n'avez pas accès à cette story.", { status: 403 });
				}
			}
		}

		const targetJson = JSON.stringify([{ content: proxiedUrl }]);
		const targetPosterJson = JSON.stringify([{ poster: proxiedUrl }]);
		const [parentPost] = await db
			.select({ id: posts.id })
			.from(posts)
			.where(
				and(
					eq(posts.sourceDomain, domain),
					or(
						sql`${posts.mediaUrls} @> ${targetJson}::jsonb`,
						sql`${posts.mediaUrls} @> ${targetPosterJson}::jsonb`
					)
				)
			)
			.limit(1);

		if (parentPost) {
			const [publiclyVisible] = await db
				.select({ id: posts.id })
				.from(posts)
				.where(and(eq(posts.id, parentPost.id), canSeePostSql(null)))
				.limit(1);

			if (!publiclyVisible) {
				cacheControl = 'private, max-age=300';
				if (!params.viewerId) {
					return new Response('Authentification requise pour voir ce média.', { status: 401 });
				}
				const [viewerAllowed] = await db
					.select({ id: posts.id })
					.from(posts)
					.where(and(eq(posts.id, parentPost.id), canSeePostSql(params.viewerId)))
					.limit(1);
				if (!viewerAllowed) {
					return new Response("Vous n'avez pas accès à ce média.", { status: 403 });
				}
			}
		}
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
				const now = new Date();
				fs.utimes(binPath, now, stat.mtime).catch(() => {});

				const hitContentType = meta.contentType || 'application/octet-stream';
				const hitHeaders = new Headers({
					'Content-Type': hitContentType,
					'Cache-Control': cacheControl,
					'X-Content-Type-Options': 'nosniff',
					'X-Federation-Cache': 'HIT'
				});
				if (shouldForceAttachmentHeader(hitContentType)) {
					hitHeaders.set('Content-Disposition', 'attachment');
				}

				return new Response(buffer, {
					status: 200,
					headers: hitHeaders
				});
			}
		} catch {
			// Cache MISS
		}
	}

	// 2. Requête sortante signée Ed25519 vers l'instance d'origine
	const fetchImpl = params.fetchImpl ?? fetch;
	const upstreamUrl = `${buildInstanceBaseUrl(domain)}${mediaPath}`;
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	const identity = await getOrCreateInstanceIdentity();
	const signedHeaders = signFederationRequest({
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		method: 'GET',
		path: mediaPath,
		rawBody: ''
	});
	const reqHeaders: Record<string, string> = {
		...signedHeaders
	};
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
	if (!isAllowedFederatedProxyContentType(contentType)) {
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
			'Cache-Control': cacheControl,
			'X-Content-Type-Options': 'nosniff',
			'X-Federation-Cache': 'BYPASS'
		});
		if (shouldForceAttachmentHeader(contentType)) {
			resHeaders.set('Content-Disposition', 'attachment');
		}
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
			evictMediaCacheIfNeeded({
				cacheDir,
				maxBytes: config.mediaCacheMaxBytes,
				ttlMs
			}).catch(() => {});
		} catch {
			// Ne jamais bloquer la réponse si l'écriture cache échoue
		}
	}

	const missHeaders = new Headers({
		'Content-Type': contentType,
		'Cache-Control': cacheControl,
		'X-Content-Type-Options': 'nosniff',
		'X-Federation-Cache': 'MISS'
	});
	if (shouldForceAttachmentHeader(contentType)) {
		missHeaders.set('Content-Disposition', 'attachment');
	}

	return new Response(buffer, {
		status: 200,
		headers: missHeaders
	});
}
