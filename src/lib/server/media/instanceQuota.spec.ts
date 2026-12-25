/**
 * @module server/media/instanceQuota.spec
 * @description Tests unitaires de la résolution et du contrôle du quota d'espace disque d'instance.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEnv, mockSettings, tmpState } = vi.hoisted(() => ({
	mockEnv: {} as Record<string, string | undefined>,
	mockSettings: {
		mediaSettings: {
			maxMediaSizeMb: 1000,
			defaultStorageQuotaBytes: 2 * 1024 * 1024 * 1024,
			orphanGracePeriodHours: 2,
			storyDurationHours: 24,
			instanceStorageQuotaBytes: null as number | null
		},
		federationSettings: {
			enabled: false,
			mediaCacheMaxBytes: 512 * 1024 * 1024
		}
	},
	tmpState: { dir: '' }
}));

vi.mock('$app/env/private', () => ({
	get MANAGED_HOSTING() {
		return mockEnv.MANAGED_HOSTING;
	},
	get MANAGED_STORAGE_QUOTA_BYTES() {
		return mockEnv.MANAGED_STORAGE_QUOTA_BYTES;
	},
	get INSTANCE_STORAGE_QUOTA_GB() {
		return mockEnv.INSTANCE_STORAGE_QUOTA_GB;
	}
}));

vi.mock('$app/env/public', () => ({
	get PUBLIC_VITRINE_URL() {
		return mockEnv.PUBLIC_VITRINE_URL;
	}
}));

vi.mock('#lib/server/instance/instanceSettings.ts', () => ({
	getInstanceSettings: vi.fn(async () => mockSettings)
}));

vi.mock('./config', () => ({
	get DATA_DIR() {
		return tmpState.dir;
	},
	get UPLOAD_DIR() {
		return path.join(tmpState.dir, 'uploads');
	},
	get BACKUPS_DIR() {
		return path.join(tmpState.dir, 'backups');
	},
	get FEDERATION_CACHE_DIR() {
		return path.join(tmpState.dir, 'federation_cache');
	}
}));

import {
	assertInstanceStorageAvailable,
	computeServerAppStorageStats,
	getInstanceStorageQuotaConfig,
	InstanceStorageQuotaError,
	invalidateStorageUsageCache
} from './instanceQuota';

describe('server/media/instanceQuota', () => {
	beforeEach(async () => {
		tmpState.dir = await fs.mkdtemp(path.join(os.tmpdir(), 'social-quota-test-'));
		await fs.mkdir(path.join(tmpState.dir, 'uploads'), { recursive: true });
		await fs.mkdir(path.join(tmpState.dir, 'backups'), { recursive: true });
		await fs.mkdir(path.join(tmpState.dir, 'federation_cache'), { recursive: true });
		for (const key of Object.keys(mockEnv)) {
			delete mockEnv[key];
		}
		mockSettings.mediaSettings.instanceStorageQuotaBytes = null;
		mockSettings.federationSettings.enabled = false;
		mockSettings.federationSettings.mediaCacheMaxBytes = 512 * 1024 * 1024;
		invalidateStorageUsageCache();
	});

	afterEach(async () => {
		if (tmpState.dir) {
			await fs.rm(tmpState.dir, { recursive: true, force: true });
		}
	});

	it('retourne managed_unconfigured sans faux 50 Go quand MANAGED_HOSTING=true sans quota', async () => {
		mockEnv.MANAGED_HOSTING = 'true';
		const cfg = await getInstanceStorageQuotaConfig();
		expect(cfg.quotaSource).toBe('managed_unconfigured');
		expect(cfg.quotaBytes).toBeNull();
		expect(cfg.canEditQuota).toBe(false);

		const stats = await computeServerAppStorageStats();
		expect(stats.quotaSource).toBe('managed_unconfigured');
		expect(stats.totalDiskBytes).toBe(0);
		expect(stats.freeDiskBytes).toBe(0);
	});

	it('applique strictement le quota managé et inclut la réserve de cache fédération', async () => {
		mockEnv.MANAGED_HOSTING = 'true';
		mockEnv.MANAGED_STORAGE_QUOTA_BYTES = String(1000);
		mockSettings.federationSettings.enabled = true;
		mockSettings.federationSettings.mediaCacheMaxBytes = 400;

		await fs.writeFile(path.join(tmpState.dir, 'uploads', 'a.bin'), Buffer.alloc(450));
		invalidateStorageUsageCache();

		// 450 (uploads) + 400 (réserve fédé) = 850 <= 1000 -> 150 octets restants
		await expect(assertInstanceStorageAvailable(150)).resolves.toBeUndefined();
		await expect(assertInstanceStorageAvailable(151)).rejects.toBeInstanceOf(
			InstanceStorageQuotaError
		);

		const stats = await computeServerAppStorageStats();
		expect(stats.quotaSource).toBe('managed');
		expect(stats.allocatedBytes).toBe(850);
		expect(stats.freeDiskBytes).toBe(150);
		expect(stats.hostTotalDiskBytes).toBe(0);
	});

	it('laisse illimité par défaut en self-hosted et autorise un plafond manuel ou env', async () => {
		const unlimited = await getInstanceStorageQuotaConfig();
		expect(unlimited.quotaSource).toBe('unlimited');
		expect(unlimited.quotaBytes).toBeNull();
		expect(unlimited.canEditQuota).toBe(true);

		mockSettings.mediaSettings.instanceStorageQuotaBytes = 500;
		const fromSettings = await getInstanceStorageQuotaConfig();
		expect(fromSettings.quotaSource).toBe('settings');
		expect(fromSettings.quotaBytes).toBe(500);
		expect(fromSettings.canEditQuota).toBe(true);

		mockEnv.INSTANCE_STORAGE_QUOTA_GB = '20';
		const fromEnv = await getInstanceStorageQuotaConfig();
		expect(fromEnv.quotaSource).toBe('env');
		expect(fromEnv.quotaBytes).toBe(20 * 1024 * 1024 * 1024);
		expect(fromEnv.canEditQuota).toBe(false);
	});
});
