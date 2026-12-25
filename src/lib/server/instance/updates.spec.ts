import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockEnv, mockGetAllBackupConfigs, mockExecuteBackupToCloud } = vi.hoisted(() => ({
	mockEnv: {} as Record<string, string | undefined>,
	mockGetAllBackupConfigs: vi.fn(),
	mockExecuteBackupToCloud: vi.fn()
}));

vi.mock('$app/env/private', () => ({
	get UPDATE_SERVER_URL() {
		return mockEnv.UPDATE_SERVER_URL;
	},
	get UPDATE_TOKEN() {
		return mockEnv.UPDATE_TOKEN;
	},
	get UPDATER_API_URL() {
		return mockEnv.UPDATER_API_URL;
	},
	get DOCKER_IMAGE() {
		return mockEnv.DOCKER_IMAGE;
	},
	get MANAGED_HOSTING() {
		return mockEnv.MANAGED_HOSTING;
	}
}));

vi.mock('#lib/server/backup/index.ts', () => ({
	getAllBackupConfigs: (...args: unknown[]) => mockGetAllBackupConfigs(...args),
	executeBackupToCloud: (...args: unknown[]) => mockExecuteBackupToCloud(...args)
}));

import {
	normalizeVersion,
	isValidSemverTag,
	compareSemver,
	getUpdaterConfigStatus,
	checkRemoteUpdate,
	triggerInstanceUpdate
} from './updates.ts';

describe('Service Mises à jour & Registre Docker (updates.ts)', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		for (const key of Object.keys(mockEnv)) {
			delete mockEnv[key];
		}
		mockGetAllBackupConfigs.mockReset();
		mockExecuteBackupToCloud.mockReset();
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	describe('Utilitaires SemVer', () => {
		it('normalise correctement les versions avec ou sans préfixe v', () => {
			expect(normalizeVersion('v1.2.3')).toBe('1.2.3');
			expect(normalizeVersion('  V2.0.10  ')).toBe('2.0.10');
			expect(normalizeVersion('0.4.1')).toBe('0.4.1');
		});

		it('valide les tags SemVer et rejette les tags non sémantiques', () => {
			expect(isValidSemverTag('1.0.0')).toBe(true);
			expect(isValidSemverTag('v2.15.3')).toBe(true);
			expect(isValidSemverTag('latest')).toBe(false);
			expect(isValidSemverTag('1.2')).toBe(false);
			expect(isValidSemverTag('1.2.3-beta')).toBe(false);
		});

		it('compare correctement les versions majeures, mineures et patch', () => {
			expect(compareSemver('1.0.1', '1.0.0')).toBeGreaterThan(0);
			expect(compareSemver('1.10.0', '1.2.9')).toBeGreaterThan(0);
			expect(compareSemver('2.0.0', '1.99.99')).toBeGreaterThan(0);
			expect(compareSemver('v1.2.3', '1.2.3')).toBe(0);
			expect(compareSemver('1.2.2', '1.2.3')).toBeLessThan(0);
		});
	});

	describe('getUpdaterConfigStatus', () => {
		it('retourne les valeurs par défaut lorsque le .env est vide', () => {
			const status = getUpdaterConfigStatus();
			expect(status.hasUpdateServerUrl).toBe(false);
			expect(status.hasUpdateToken).toBe(false);
			expect(status.updaterApiUrl).toBe('http://updater:8080');
			expect(status.dockerImage).toBeNull();
		});

		it('nettoie les slashs finaux et détecte la configuration active', () => {
			mockEnv.UPDATE_SERVER_URL = 'https://registry.delicieux-squelette.xyz///';
			mockEnv.UPDATE_TOKEN = 'secret-token';
			mockEnv.UPDATER_API_URL = 'http://updater:8080/';
			mockEnv.DOCKER_IMAGE = 'registry.delicieux-squelette.xyz/social:latest';

			const status = getUpdaterConfigStatus();
			expect(status.hasUpdateServerUrl).toBe(true);
			expect(status.updateServerUrl).toBe('https://registry.delicieux-squelette.xyz');
			expect(status.hasUpdateToken).toBe(true);
			expect(status.updaterApiUrl).toBe('http://updater:8080');
			expect(status.dockerImage).toBe('registry.delicieux-squelette.xyz/social:latest');
		});
	});

	describe('checkRemoteUpdate', () => {
		it('indique non configuré si UPDATE_SERVER_URL est absent', async () => {
			const res = await checkRemoteUpdate();
			expect(res.configured).toBe(false);
			expect(res.hasUpdate).toBe(false);
			expect(res.error).toContain('UPDATE_SERVER_URL');
		});

		it('détecte une mise à jour depuis un registre Docker V2 et lit les labels OCI', async () => {
			mockEnv.UPDATE_SERVER_URL = 'https://registry.delicieux-squelette.xyz';
			mockEnv.DOCKER_IMAGE = 'registry.delicieux-squelette.xyz/social:latest';

			globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input);
				if (url.endsWith('/v2/social/tags/list')) {
					return new Response(
						JSON.stringify({ name: 'social', tags: ['latest', '0.0.1', '99.2.0', '99.1.5'] }),
						{ status: 200 }
					);
				}
				if (url.endsWith('/v2/social/manifests/99.2.0')) {
					return new Response(JSON.stringify({ config: { digest: 'sha256:abcdef' } }), {
						status: 200
					});
				}
				if (url.endsWith('/v2/social/blobs/sha256%3Aabcdef')) {
					return new Response(
						JSON.stringify({
							config: {
								Labels: {
									'org.opencontainers.image.created': '2026-12-05T14:00:00Z',
									'org.opencontainers.image.description': 'Corrections de sécurité et vitrine'
								}
							}
						}),
						{ status: 200 }
					);
				}
				return new Response('Not found', { status: 404 });
			}) as typeof fetch;

			const res = await checkRemoteUpdate();
			expect(res.configured).toBe(true);
			expect(res.error).toBeNull();
			expect(res.hasUpdate).toBe(true);
			expect(res.latest?.version).toBe('99.2.0');
			expect(res.latest?.publishedAt).toBe('2026-12-05T14:00:00Z');
			expect(res.latest?.changelog).toBe('Corrections de sécurité et vitrine');
			expect(res.availableVersions).toEqual(['99.2.0', '99.1.5', '0.0.1']);
		});

		it('bascule sur /api/version si le registre V2 ne répond pas', async () => {
			mockEnv.UPDATE_SERVER_URL = 'https://update.example.com';

			globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input);
				if (url.includes('/v2/')) {
					return new Response('Not found', { status: 404 });
				}
				if (url.endsWith('/api/version')) {
					return new Response(
						JSON.stringify({
							version: '99.0.0',
							publishedAt: '2026-12-05T12:00:00Z',
							changelog: 'Fallback JSON'
						}),
						{ status: 200 }
					);
				}
				return new Response('Not found', { status: 404 });
			}) as typeof fetch;

			const res = await checkRemoteUpdate();
			expect(res.error).toBeNull();
			expect(res.hasUpdate).toBe(true);
			expect(res.latest?.version).toBe('99.0.0');
			expect(res.latest?.changelog).toBe('Fallback JSON');
		});

		it("renvoie une erreur claire si aucune version n'est publiée", async () => {
			mockEnv.UPDATE_SERVER_URL = 'https://registry.delicieux-squelette.xyz';
			globalThis.fetch = vi.fn(
				async () => new Response('Not found', { status: 404 })
			) as typeof fetch;

			const res = await checkRemoteUpdate();
			expect(res.configured).toBe(true);
			expect(res.hasUpdate).toBe(false);
			expect(res.latest).toBeNull();
			expect(res.error).toContain('Aucune version publiée');
		});
	});

	describe('triggerInstanceUpdate', () => {
		it('refuse si UPDATE_TOKEN est absent', async () => {
			const res = await triggerInstanceUpdate();
			expect(res.success).toBe(false);
			expect(res.message).toContain('UPDATE_TOKEN');
		});

		it('appelle Watchtower /v1/update avec Bearer token et réussit', async () => {
			mockEnv.UPDATE_TOKEN = 'super-token';
			mockEnv.UPDATER_API_URL = 'http://updater:8080';

			const fetchSpy = vi.fn(async () => new Response('OK', { status: 200 }));
			globalThis.fetch = fetchSpy as unknown as typeof fetch;

			const res = await triggerInstanceUpdate();
			expect(res.success).toBe(true);
			expect(fetchSpy).toHaveBeenCalledWith(
				'http://updater:8080/v1/update',
				expect.objectContaining({
					method: 'POST',
					headers: { Authorization: 'Bearer super-token' }
				})
			);
		});

		it('renvoie une erreur si Watchtower refuse le token (401)', async () => {
			mockEnv.UPDATE_TOKEN = 'bad-token';
			globalThis.fetch = vi.fn(
				async () => new Response('Unauthorized', { status: 401 })
			) as typeof fetch;

			const res = await triggerInstanceUpdate();
			expect(res.success).toBe(false);
			expect(res.message).toContain('HTTP 401');
		});

		it('annule la mise à jour si la sauvegarde Cloud préalable échoue', async () => {
			mockEnv.UPDATE_TOKEN = 'super-token';
			mockGetAllBackupConfigs.mockResolvedValue([
				{
					id: 'cfg-1',
					name: 'Nextcloud',
					enabled: true,
					webdavUrl: 'https://cloud.example.com/remote.php/dav',
					webdavUsername: 'user',
					webdavPassword: 'pwd'
				}
			]);
			mockExecuteBackupToCloud.mockResolvedValue({ success: false, error: 'Disque plein' });

			const fetchSpy = vi.fn();
			globalThis.fetch = fetchSpy as unknown as typeof fetch;

			const res = await triggerInstanceUpdate({ runBackupFirst: true });
			expect(res.success).toBe(false);
			expect(res.backupExecuted).toBe(false);
			expect(res.message).toContain('Nextcloud');
			expect(res.message).toContain('Disque plein');
			expect(fetchSpy).not.toHaveBeenCalled();
		});
	});
});
