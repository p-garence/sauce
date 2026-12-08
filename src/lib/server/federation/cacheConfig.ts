/**
 * @module server/federation/cacheConfig
 * @description Lecture, normalisation et validation des stratégies de cache et quotas médias de la fédération.
 */

import type { FederationFeedCacheStrategy, InstanceFederationSettings } from '$lib/types';
import { getInstanceSettings } from '$lib/server/instanceSettings';

export const FEDERATION_CACHE_LIMITS = {
	minFeedTtlSeconds: 10,
	maxFeedTtlSeconds: 86400, // 24 h
	minDirectorySyncMinutes: 1,
	maxDirectorySyncMinutes: 1440, // 24 h
	minTimeoutMs: 500,
	maxTimeoutMs: 30000,
	minMediaCacheBytes: 0, // 0 = proxy streaming pur sans disque
	maxMediaCacheBytes: 50 * 1024 * 1024 * 1024, // 50 Go
	minMediaTtlHours: 1,
	maxMediaTtlHours: 720 // 30 jours
} as const;

export const DEFAULT_FEDERATION_CACHE_CONFIG: InstanceFederationSettings = {
	enabled: false,
	feedCacheStrategy: 'memory',
	feedCacheTtlSeconds: 120,
	directorySyncIntervalMinutes: 15,
	remoteFetchTimeoutMs: 3000,
	mediaCacheMaxBytes: 512 * 1024 * 1024, // 512 Mo
	mediaCacheTtlHours: 24
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
	const num = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.min(max, Math.max(min, Math.round(num)));
}

/**
 * Normalise et borne un objet partiel de configuration de fédération.
 */
export function normalizeFederationSettings(
	raw?: Partial<InstanceFederationSettings> | null
): InstanceFederationSettings {
	const strategy: FederationFeedCacheStrategy = raw?.feedCacheStrategy === 'db' ? 'db' : 'memory';

	return {
		enabled: Boolean(raw?.enabled),
		feedCacheStrategy: strategy,
		feedCacheTtlSeconds: clampInt(
			raw?.feedCacheTtlSeconds,
			DEFAULT_FEDERATION_CACHE_CONFIG.feedCacheTtlSeconds,
			FEDERATION_CACHE_LIMITS.minFeedTtlSeconds,
			FEDERATION_CACHE_LIMITS.maxFeedTtlSeconds
		),
		directorySyncIntervalMinutes: clampInt(
			raw?.directorySyncIntervalMinutes,
			DEFAULT_FEDERATION_CACHE_CONFIG.directorySyncIntervalMinutes,
			FEDERATION_CACHE_LIMITS.minDirectorySyncMinutes,
			FEDERATION_CACHE_LIMITS.maxDirectorySyncMinutes
		),
		remoteFetchTimeoutMs: clampInt(
			raw?.remoteFetchTimeoutMs,
			DEFAULT_FEDERATION_CACHE_CONFIG.remoteFetchTimeoutMs,
			FEDERATION_CACHE_LIMITS.minTimeoutMs,
			FEDERATION_CACHE_LIMITS.maxTimeoutMs
		),
		mediaCacheMaxBytes: clampInt(
			raw?.mediaCacheMaxBytes,
			DEFAULT_FEDERATION_CACHE_CONFIG.mediaCacheMaxBytes,
			FEDERATION_CACHE_LIMITS.minMediaCacheBytes,
			FEDERATION_CACHE_LIMITS.maxMediaCacheBytes
		),
		mediaCacheTtlHours: clampInt(
			raw?.mediaCacheTtlHours,
			DEFAULT_FEDERATION_CACHE_CONFIG.mediaCacheTtlHours,
			FEDERATION_CACHE_LIMITS.minMediaTtlHours,
			FEDERATION_CACHE_LIMITS.maxMediaTtlHours
		)
	};
}

/**
 * Récupère la configuration de cache/quota de fédération active (mise en cache mémoire via `getInstanceSettings`).
 */
export async function getFederationCacheConfig(): Promise<InstanceFederationSettings> {
	const settings = await getInstanceSettings();
	return normalizeFederationSettings(settings.federationSettings);
}

/**
 * Vérifie que la fédération locale est active (instance publique + fédération activée).
 */
export async function assertLocalFederationEnabled(): Promise<void> {
	const settings = await getInstanceSettings();
	if (!settings.privacySettings.isPublicInstance) {
		throw new Error("La fédération nécessite que l'instance soit en mode public.");
	}
	if (!settings.federationSettings?.enabled) {
		throw new Error("La fédération n'est pas activée sur cette instance.");
	}
}
