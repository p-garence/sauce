import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { normalizeFederationSettings } from './cacheConfig';
import {
	assertSafeRemoteMediaPath,
	evictMediaCacheIfNeeded,
	getFederationMediaCacheStats,
	purgeFederationMediaCache
} from './mediaProxy';
import { buildFederationMediaProxyUrl } from './network';

const tempDirs: string[] = [];

async function makeTempCacheDir(): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-fed-cache-'));
	tempDirs.push(dir);
	return dir;
}

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) {
			await fs.rm(dir, { recursive: true, force: true });
		}
	}
});

describe('federation/cacheConfig', () => {
	it('normalise les stratégies memory/db et borne les TTLs & quotas', () => {
		const cfg = normalizeFederationSettings({
			enabled: true,
			feedCacheStrategy: 'db',
			feedCacheTtlSeconds: 240,
			directorySyncIntervalMinutes: 30,
			remoteFetchTimeoutMs: 4500,
			mediaCacheMaxBytes: 0,
			mediaCacheTtlHours: 48
		});

		expect(cfg.enabled).toBe(true);
		expect(cfg.feedCacheStrategy).toBe('db');
		expect(cfg.feedCacheTtlSeconds).toBe(240);
		expect(cfg.directorySyncIntervalMinutes).toBe(30);
		expect(cfg.remoteFetchTimeoutMs).toBe(4500);
		expect(cfg.mediaCacheMaxBytes).toBe(0);
		expect(cfg.mediaCacheTtlHours).toBe(48);

		const clamped = normalizeFederationSettings({
			feedCacheStrategy: 'memory',
			feedCacheTtlSeconds: 1,
			remoteFetchTimeoutMs: 999999,
			mediaCacheMaxBytes: -500
		});
		expect(clamped.feedCacheTtlSeconds).toBe(10);
		expect(clamped.remoteFetchTimeoutMs).toBe(30000);
		expect(clamped.mediaCacheMaxBytes).toBe(0);
	});
});

describe('federation/mediaProxy (chemins, quota & LRU)', () => {
	it('valide les chemins médias distants et bloque le path traversal', () => {
		expect(assertSafeRemoteMediaPath('/media/abc.webp')).toBe('/media/abc.webp');
		expect(assertSafeRemoteMediaPath('/uploads/avatar.jpg')).toBe('/uploads/avatar.jpg');
		expect(() => assertSafeRemoteMediaPath('/media/../etc/passwd')).toThrow();
		expect(() => assertSafeRemoteMediaPath('/api/admin/users')).toThrow();
		expect(() => assertSafeRemoteMediaPath('media/no-leading-slash.jpg')).toThrow();
	});

	it('construit une URL proxy propre depuis un chemin relatif ou absolu', () => {
		expect(buildFederationMediaProxyUrl('amis.exemple.fr', '/media/photo.webp')).toBe(
			'/api/federation/media?domain=amis.exemple.fr&path=%2Fmedia%2Fphoto.webp'
		);
		expect(
			buildFederationMediaProxyUrl('amis.exemple.fr', 'https://amis.exemple.fr/uploads/a.png')
		).toBe('/api/federation/media?domain=amis.exemple.fr&path=%2Fuploads%2Fa.png');
		expect(buildFederationMediaProxyUrl('amis.exemple.fr', null)).toBeNull();
	});

	it('évince les fichiers expirés puis applique le quota LRU strictement', async () => {
		const cacheDir = await makeTempCacheDir();
		const domainDir = path.join(cacheDir, 'amis.exemple.fr');
		await fs.mkdir(domainDir, { recursive: true });

		const now = Date.now();
		const fOld = path.join(domainDir, 'old.bin');
		const fMid = path.join(domainDir, 'mid.bin');
		const fNew = path.join(domainDir, 'new.bin');
		const fExp = path.join(domainDir, 'expired.bin');

		await Promise.all([
			fs.writeFile(fOld, Buffer.alloc(1000)),
			fs.writeFile(fMid, Buffer.alloc(1000)),
			fs.writeFile(fNew, Buffer.alloc(1000)),
			fs.writeFile(fExp, Buffer.alloc(1000))
		]);

		// Régler les timestamps atime / mtime
		await fs.utimes(fExp, new Date(now - 50000), new Date(now - 50000)); // expiré (> 10s)
		await fs.utimes(fOld, new Date(now - 5000), new Date(now - 5000)); // LRU #1
		await fs.utimes(fMid, new Date(now - 3000), new Date(now - 3000)); // LRU #2
		await fs.utimes(fNew, new Date(now - 1000), new Date(now - 1000)); // le plus récent

		// Quota 2000 octets, TTL 10s : expired + old doivent être supprimés, mid + new conservés
		const res = await evictMediaCacheIfNeeded({
			cacheDir,
			maxBytes: 2000,
			ttlMs: 10000,
			nowMs: now
		});

		expect(res.evictedCount).toBe(2);
		expect(res.remainingBytes).toBe(2000);

		const stats = await getFederationMediaCacheStats({ cacheDir, maxBytes: 4000 });
		expect(stats.fileCount).toBe(2);
		expect(stats.totalBytes).toBe(2000);
		expect(stats.usagePercent).toBe(50);

		await purgeFederationMediaCache('amis.exemple.fr', { cacheDir });
		const afterPurge = await getFederationMediaCacheStats({ cacheDir, maxBytes: 4000 });
		expect(afterPurge.fileCount).toBe(0);
		expect(afterPurge.totalBytes).toBe(0);
	});
});
