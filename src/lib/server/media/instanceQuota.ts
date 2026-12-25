/**
 * @module server/media/instanceQuota
 * @description Résolution et contrôle du quota d'espace disque global de l'instance (/app/data).
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import {
	MANAGED_HOSTING,
	MANAGED_STORAGE_QUOTA_BYTES,
	INSTANCE_STORAGE_QUOTA_GB
} from '$app/env/private';
import { PUBLIC_VITRINE_URL } from '$app/env/public';

import type { InstanceStorageQuotaSource, ServerAppStorageStats } from '#lib/types/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { formatBytes } from '#lib/utils/format.ts';
import { BACKUPS_DIR, FEDERATION_CACHE_DIR, UPLOAD_DIR } from './config';

const GB = 1024 * 1024 * 1024;
const USAGE_CACHE_TTL_MS = 15_000;

export interface InstanceStorageQuotaConfig {
	quotaBytes: number | null;
	quotaSource: InstanceStorageQuotaSource;
	canEditQuota: boolean;
	isManagedHosting: boolean;
	vitrineUrl: string | null;
}

export interface DataDiskUsageSnapshot {
	uploadsBytes: number;
	uploadsCount: number;
	backupsBytes: number;
	federationCacheBytes: number;
	measuredAt: number;
}

let cachedUsage: DataDiskUsageSnapshot | null = null;

/**
 * Erreur métier levée lorsqu'une écriture dépasserait le plafond d'espace disque de l'instance.
 */
export class InstanceStorageQuotaError extends Error {
	readonly status = 507;

	constructor(message: string) {
		super(message);
		this.name = 'InstanceStorageQuotaError';
	}
}

/**
 * Invalide le cache mémoire d'occupation disque suite à un upload, une purge ou une sauvegarde.
 */
export function invalidateStorageUsageCache(): void {
	cachedUsage = null;
}

function parsePositiveInt(raw: string | undefined): number | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const num = Number(trimmed);
	if (!Number.isFinite(num) || num <= 0) return null;
	return Math.floor(num);
}

function normalizeOptionalUrl(raw: string | undefined): string | null {
	const trimmed = raw?.trim();
	if (!trimmed) return null;
	return trimmed.replace(/\/+$/, '');
}

/**
 * Résout la configuration de quota d'espace disque de l'instance.
 * - Mode hébergé (MANAGED_HOSTING=true) : dicté uniquement par MANAGED_STORAGE_QUOTA_BYTES.
 *   En l'absence de valeur valide, retourne explicitement `managed_unconfigured` (aucun faux 50 Go).
 * - Mode auto-hébergé : variable d'env INSTANCE_STORAGE_QUOTA_GB (non éditable en UI),
 *   sinon réglage admin `mediaSettings.instanceStorageQuotaBytes`, sinon illimité.
 */
export async function getInstanceStorageQuotaConfig(): Promise<InstanceStorageQuotaConfig> {
	const isManagedHosting = MANAGED_HOSTING?.trim().toLowerCase() === 'true';
	const vitrineUrl = normalizeOptionalUrl(PUBLIC_VITRINE_URL);

	if (isManagedHosting) {
		const managedBytes = parsePositiveInt(MANAGED_STORAGE_QUOTA_BYTES);
		if (managedBytes === null) {
			return {
				quotaBytes: null,
				quotaSource: 'managed_unconfigured',
				canEditQuota: false,
				isManagedHosting: true,
				vitrineUrl
			};
		}
		return {
			quotaBytes: managedBytes,
			quotaSource: 'managed',
			canEditQuota: false,
			isManagedHosting: true,
			vitrineUrl
		};
	}

	const envQuotaGb = parsePositiveInt(INSTANCE_STORAGE_QUOTA_GB);
	if (envQuotaGb !== null) {
		return {
			quotaBytes: envQuotaGb * GB,
			quotaSource: 'env',
			canEditQuota: false,
			isManagedHosting: false,
			vitrineUrl
		};
	}

	const settings = await getInstanceSettings();
	const configuredBytes = settings.mediaSettings.instanceStorageQuotaBytes;
	if (
		typeof configuredBytes === 'number' &&
		Number.isFinite(configuredBytes) &&
		configuredBytes > 0
	) {
		return {
			quotaBytes: Math.floor(configuredBytes),
			quotaSource: 'settings',
			canEditQuota: true,
			isManagedHosting: false,
			vitrineUrl
		};
	}

	return {
		quotaBytes: null,
		quotaSource: 'unlimited',
		canEditQuota: true,
		isManagedHosting: false,
		vitrineUrl
	};
}

/**
 * Calcule récursivement la taille en octets d'un répertoire (ignore les entrées inaccessibles).
 */
async function computeDirectoryBytes(dirPath: string): Promise<number> {
	let total = 0;
	let entries;
	try {
		entries = await fs.readdir(dirPath, { withFileTypes: true });
	} catch {
		return 0;
	}

	for (const entry of entries) {
		if (entry.name.startsWith('.') || entry.name.startsWith('temp_')) continue;
		const fullPath = path.join(dirPath, entry.name);
		try {
			if (entry.isDirectory()) {
				total += await computeDirectoryBytes(fullPath);
			} else if (entry.isFile()) {
				const st = await fs.stat(fullPath);
				total += st.size;
			}
		} catch {
			// ignore les fichiers supprimés en cours de parcours
		}
	}
	return total;
}

/**
 * Mesure la taille de uploads/, backups/ et federation_cache/ dans /app/data.
 */
async function measureDataDiskUsage(): Promise<DataDiskUsageSnapshot> {
	await fs.mkdir(UPLOAD_DIR, { recursive: true }).catch(() => {});

	let uploadsBytes = 0;
	let uploadsCount = 0;
	try {
		const files = await fs.readdir(UPLOAD_DIR);
		for (const file of files) {
			if (file.startsWith('.') || file.startsWith('temp_')) continue;
			try {
				const st = await fs.stat(path.join(UPLOAD_DIR, file));
				if (st.isFile()) {
					uploadsBytes += st.size;
					uploadsCount++;
				}
			} catch {
				// ignore
			}
		}
	} catch {
		// ignore
	}

	const [backupsBytes, federationCacheBytes] = await Promise.all([
		computeDirectoryBytes(BACKUPS_DIR),
		computeDirectoryBytes(FEDERATION_CACHE_DIR)
	]);

	return {
		uploadsBytes,
		uploadsCount,
		backupsBytes,
		federationCacheBytes,
		measuredAt: Date.now()
	};
}

/**
 * Retourne l'occupation disque de /app/data avec un cache mémoire court de 15 s.
 */
export async function getCachedDataDiskUsage(forceRefresh = false): Promise<DataDiskUsageSnapshot> {
	if (!forceRefresh && cachedUsage && Date.now() - cachedUsage.measuredAt < USAGE_CACHE_TTL_MS) {
		return cachedUsage;
	}
	const snapshot = await measureDataDiskUsage();
	cachedUsage = snapshot;
	return snapshot;
}

/**
 * Retourne la réserve de cache fédération à compter dans le budget d'instance.
 * Si la fédération est active, le plafond configuré (`mediaCacheMaxBytes`) est réservé.
 */
export async function getFederationCacheReservedBytes(): Promise<number> {
	const settings = await getInstanceSettings();
	if (!settings.federationSettings.enabled) return 0;
	const maxBytes = settings.federationSettings.mediaCacheMaxBytes;
	return typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
		? Math.floor(maxBytes)
		: 0;
}

/**
 * Vérifie que l'instance dispose de suffisamment d'espace disponible dans son quota (/app/data)
 * avant ou juste après écriture d'un média.
 * Ne bloque pas si le quota est illimité (self-hosted sans plafond) ou non configuré.
 */
export async function assertInstanceStorageAvailable(incomingBytes = 0): Promise<void> {
	const quotaConfig = await getInstanceStorageQuotaConfig();
	if (quotaConfig.quotaBytes === null) return;

	const [usage, reservedCacheBytes] = await Promise.all([
		getCachedDataDiskUsage(),
		getFederationCacheReservedBytes()
	]);

	const effectiveCacheBudget = Math.max(usage.federationCacheBytes, reservedCacheBytes);
	const allocatedBytes = usage.uploadsBytes + usage.backupsBytes + effectiveCacheBudget;
	const projectedBytes = allocatedBytes + Math.max(0, incomingBytes);

	if (projectedBytes > quotaConfig.quotaBytes) {
		const remainingBytes = Math.max(0, quotaConfig.quotaBytes - allocatedBytes);
		throw new InstanceStorageQuotaError(
			`Espace de stockage de l'instance atteint (disponible : ${formatBytes(remainingBytes)} sur ${formatBytes(quotaConfig.quotaBytes)}). Contactez l'administrateur de l'instance.`
		);
	}
}

/**
 * Calcule les statistiques complètes d'espace disque de l'instance (/app/data + quota effectif).
 */
export async function computeServerAppStorageStats(): Promise<ServerAppStorageStats> {
	try {
		const [quotaConfig, usage, federationCacheReservedBytes] = await Promise.all([
			getInstanceStorageQuotaConfig(),
			getCachedDataDiskUsage(true),
			getFederationCacheReservedBytes()
		]);

		let hostFreeDiskBytes = 0;
		let hostTotalDiskBytes = 0;
		if (!quotaConfig.isManagedHosting) {
			try {
				const statFs = await fs.statfs(UPLOAD_DIR);
				hostFreeDiskBytes = statFs.bavail * statFs.bsize;
				hostTotalDiskBytes = statFs.blocks * statFs.bsize;
			} catch {
				// ignore
			}
		}

		const totalDataBytes = usage.uploadsBytes + usage.backupsBytes + usage.federationCacheBytes;
		const effectiveCacheBudget = Math.max(usage.federationCacheBytes, federationCacheReservedBytes);
		const allocatedBytes = usage.uploadsBytes + usage.backupsBytes + effectiveCacheBudget;

		let totalDiskBytes = hostTotalDiskBytes;
		let freeDiskBytes = hostFreeDiskBytes;

		if (quotaConfig.quotaBytes !== null) {
			totalDiskBytes = quotaConfig.quotaBytes;
			freeDiskBytes = Math.max(0, quotaConfig.quotaBytes - allocatedBytes);
		} else if (quotaConfig.quotaSource === 'managed_unconfigured') {
			totalDiskBytes = 0;
			freeDiskBytes = 0;
		}

		return {
			totalAppBytes: usage.uploadsBytes,
			backupsBytes: usage.backupsBytes,
			federationCacheBytes: usage.federationCacheBytes,
			federationCacheReservedBytes,
			totalDataBytes,
			allocatedBytes,
			quotaBytes: quotaConfig.quotaBytes,
			quotaSource: quotaConfig.quotaSource,
			canEditQuota: quotaConfig.canEditQuota,
			isManagedHosting: quotaConfig.isManagedHosting,
			vitrineUrl: quotaConfig.vitrineUrl,
			freeDiskBytes,
			totalDiskBytes,
			hostFreeDiskBytes,
			hostTotalDiskBytes,
			uploadsCount: usage.uploadsCount
		};
	} catch (err) {
		console.error('Erreur computeServerAppStorageStats:', err);
		return {
			totalAppBytes: 0,
			backupsBytes: 0,
			federationCacheBytes: 0,
			federationCacheReservedBytes: 0,
			totalDataBytes: 0,
			allocatedBytes: 0,
			quotaBytes: null,
			quotaSource: 'unlimited',
			canEditQuota: false,
			isManagedHosting: false,
			vitrineUrl: null,
			freeDiskBytes: 0,
			totalDiskBytes: 0,
			hostFreeDiskBytes: 0,
			hostTotalDiskBytes: 0,
			uploadsCount: 0
		};
	}
}
