/**
 * @module server/updates
 * @description Service de vérification et de déclenchement des mises à jour de l'instance
 * via le registre Docker V2 (ou endpoint de version) et le conteneur sidecar Watchtower.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
	UPDATE_SERVER_URL,
	UPDATE_TOKEN,
	UPDATER_API_URL,
	DOCKER_IMAGE,
	MANAGED_HOSTING
} from '$app/env/private';

import { getAllBackupConfigs, executeBackupToCloud } from '#lib/server/backup/index.ts';

export interface VersionInfo {
	version: string;
	publishedAt: string | null;
	changelog: string | null;
}

export interface UpdateCheckResult {
	configured: boolean;
	updateServerUrl: string | null;
	current: VersionInfo;
	latest: VersionInfo | null;
	hasUpdate: boolean;
	availableVersions: string[];
	error: string | null;
}

export interface UpdaterConfigStatus {
	hasUpdateServerUrl: boolean;
	updateServerUrl: string | null;
	hasUpdateToken: boolean;
	updaterApiUrl: string;
	dockerImage: string | null;
	isManagedHosting: boolean;
}

/**
 * Normalise une chaîne de version (retire un éventuel préfixe 'v').
 */
export function normalizeVersion(version: string): string {
	return version.trim().replace(/^v/i, '');
}

/**
 * Vérifie si un tag correspond à une version sémantique valide (X.Y.Z).
 */
export function isValidSemverTag(tag: string): boolean {
	return /^v?\d+\.\d+\.\d+$/.test(tag.trim());
}

/**
 * Compare deux versions sémantiques X.Y.Z.
 * Retourne > 0 si a > b, < 0 si a < b, et 0 si a === b.
 */
export function compareSemver(a: string, b: string): number {
	const partsA = normalizeVersion(a)
		.split('.')
		.map((n) => parseInt(n, 10) || 0);
	const partsB = normalizeVersion(b)
		.split('.')
		.map((n) => parseInt(n, 10) || 0);

	for (let i = 0; i < 3; i++) {
		const diff = (partsA[i] || 0) - (partsB[i] || 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

/**
 * Lit les informations de version locale depuis `version.json` (avec fallback sur `package.json`).
 */
export function getCurrentVersionInfo(): VersionInfo {
	try {
		const versionFilePath = path.resolve(process.cwd(), 'version.json');
		if (fs.existsSync(versionFilePath)) {
			const raw = JSON.parse(fs.readFileSync(versionFilePath, 'utf-8')) as Partial<VersionInfo>;
			if (raw.version) {
				return {
					version: normalizeVersion(raw.version),
					publishedAt: raw.publishedAt || null,
					changelog: raw.changelog || null
				};
			}
		}
	} catch {
		// Fallback sur package.json
	}

	try {
		const pkgPath = path.resolve(process.cwd(), 'package.json');
		if (fs.existsSync(pkgPath)) {
			const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
			if (pkg.version) {
				return {
					version: normalizeVersion(pkg.version),
					publishedAt: null,
					changelog: null
				};
			}
		}
	} catch {
		// Ignorer
	}

	return {
		version: '0.0.1',
		publishedAt: null,
		changelog: null
	};
}

/**
 * Retourne l'état de la configuration des variables d'environnement liées aux mises à jour.
 */
export function getUpdaterConfigStatus(): UpdaterConfigStatus {
	const updateServerUrl = (UPDATE_SERVER_URL || '').trim().replace(/\/+$/, '') || null;
	const updateToken = (UPDATE_TOKEN || '').trim();
	const updaterApiUrl = (UPDATER_API_URL || 'http://updater:8080').trim().replace(/\/+$/, '');
	const dockerImage = (DOCKER_IMAGE || '').trim() || null;

	return {
		hasUpdateServerUrl: Boolean(updateServerUrl),
		updateServerUrl,
		hasUpdateToken: Boolean(updateToken),
		updaterApiUrl,
		dockerImage,
		isManagedHosting: MANAGED_HOSTING === 'true'
	};
}

/**
 * Extrait le nom du dépôt d'image (par défaut 'social') depuis DOCKER_IMAGE si défini.
 */
function resolveRepositoryName(): string {
	const dockerImage = (DOCKER_IMAGE || '').trim();
	if (!dockerImage) return 'social';
	const withoutTag = dockerImage.split(':')[0] || '';
	const parts = withoutTag.split('/').filter(Boolean);
	if (parts.length >= 2) {
		return parts.slice(1).join('/');
	}
	return 'social';
}

/**
 * Interroge l'API HTTP V2 d'un registre Docker (`registry:2`) pour récupérer
 * la liste des versions sémantiques et les métadonnées OCI de la dernière version.
 */
async function fetchRegistryVersionInfo(
	baseUrl: string
): Promise<{ latest: VersionInfo; availableVersions: string[] } | null> {
	const repoName = resolveRepositoryName();
	const tagsUrl = `${baseUrl}/v2/${repoName}/tags/list`;

	const tagsRes = await fetch(tagsUrl, {
		headers: { Accept: 'application/json' },
		signal: AbortSignal.timeout(6000)
	});

	if (!tagsRes.ok) {
		return null;
	}

	const tagsData = (await tagsRes.json()) as { tags?: string[] | null };
	if (!Array.isArray(tagsData.tags)) {
		return null;
	}

	const semverTags = tagsData.tags.filter(isValidSemverTag);
	if (semverTags.length === 0) {
		return null;
	}

	semverTags.sort((a, b) => compareSemver(b, a));
	const latestRawTag = semverTags[0];
	const latestVersion = normalizeVersion(latestRawTag);
	const availableVersions = semverTags.map(normalizeVersion);

	let publishedAt: string | null = null;
	let changelog: string | null = null;

	try {
		const manifestUrl = `${baseUrl}/v2/${repoName}/manifests/${encodeURIComponent(latestRawTag)}`;
		const manifestRes = await fetch(manifestUrl, {
			headers: {
				Accept:
					'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'
			},
			signal: AbortSignal.timeout(5000)
		});

		if (manifestRes.ok) {
			const manifest = (await manifestRes.json()) as { config?: { digest?: string } };
			const configDigest = manifest.config?.digest;
			if (configDigest) {
				const blobUrl = `${baseUrl}/v2/${repoName}/blobs/${encodeURIComponent(configDigest)}`;
				const blobRes = await fetch(blobUrl, {
					headers: { Accept: 'application/json' },
					signal: AbortSignal.timeout(5000)
				});
				if (blobRes.ok) {
					const blobData = (await blobRes.json()) as {
						created?: string;
						config?: { Labels?: Record<string, string> };
					};
					const labels = blobData.config?.Labels || {};
					publishedAt = labels['org.opencontainers.image.created'] || blobData.created || null;
					changelog = labels['org.opencontainers.image.description'] || null;
				}
			}
		}
	} catch {
		// Si la lecture du blob de configuration échoue, on conserve au moins le numéro de version
	}

	return {
		latest: {
			version: latestVersion,
			publishedAt,
			changelog
		},
		availableVersions
	};
}

/**
 * Fallback : interroge un endpoint JSON direct (`/api/version` ou `/version.json`).
 */
async function fetchWebEndpointVersionInfo(baseUrl: string): Promise<VersionInfo | null> {
	const candidateUrls =
		baseUrl.endsWith('.json') || baseUrl.endsWith('/api/version')
			? [baseUrl]
			: [`${baseUrl}/api/version`, `${baseUrl}/version.json`];

	for (const url of candidateUrls) {
		try {
			const res = await fetch(url, {
				headers: { Accept: 'application/json' },
				signal: AbortSignal.timeout(5000)
			});
			if (!res.ok) continue;
			const data = (await res.json()) as Partial<VersionInfo>;
			if (data && typeof data.version === 'string' && isValidSemverTag(data.version)) {
				return {
					version: normalizeVersion(data.version),
					publishedAt: data.publishedAt || null,
					changelog: data.changelog || null
				};
			}
		} catch {
			// Essayer l'URL suivante
		}
	}
	return null;
}

/**
 * Vérifie auprès du serveur configuré dans `UPDATE_SERVER_URL` si une mise à jour est disponible.
 */
export async function checkRemoteUpdate(): Promise<UpdateCheckResult> {
	const current = getCurrentVersionInfo();
	const config = getUpdaterConfigStatus();

	if (!config.hasUpdateServerUrl || !config.updateServerUrl) {
		return {
			configured: false,
			updateServerUrl: null,
			current,
			latest: null,
			hasUpdate: false,
			availableVersions: [],
			error: "La variable UPDATE_SERVER_URL n'est pas configurée dans le fichier .env."
		};
	}

	try {
		const registryResult = await fetchRegistryVersionInfo(config.updateServerUrl).catch(() => null);
		if (registryResult) {
			const hasUpdate = compareSemver(registryResult.latest.version, current.version) > 0;
			return {
				configured: true,
				updateServerUrl: config.updateServerUrl,
				current,
				latest: registryResult.latest,
				hasUpdate,
				availableVersions: registryResult.availableVersions,
				error: null
			};
		}

		const webResult = await fetchWebEndpointVersionInfo(config.updateServerUrl);
		if (webResult) {
			const hasUpdate = compareSemver(webResult.version, current.version) > 0;
			return {
				configured: true,
				updateServerUrl: config.updateServerUrl,
				current,
				latest: webResult,
				hasUpdate,
				availableVersions: [webResult.version],
				error: null
			};
		}

		return {
			configured: true,
			updateServerUrl: config.updateServerUrl,
			current,
			latest: null,
			hasUpdate: false,
			availableVersions: [],
			error:
				'Aucune version publiée trouvée sur le serveur de mise à jour (vérifiez que votre première release a été poussée sur le registre).'
		};
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Impossible de joindre le serveur de mise à jour.';
		return {
			configured: true,
			updateServerUrl: config.updateServerUrl,
			current,
			latest: null,
			hasUpdate: false,
			availableVersions: [],
			error: `Impossible de contacter ${config.updateServerUrl} : ${message}`
		};
	}
}

/**
 * Déclenche la mise à jour de l'instance via le conteneur `updater` (Watchtower HTTP API),
 * avec exécution optionnelle préalable des sauvegardes Cloud actives.
 */
export async function triggerInstanceUpdate(options?: {
	runBackupFirst?: boolean;
}): Promise<{ success: boolean; message: string; backupExecuted: boolean }> {
	const config = getUpdaterConfigStatus();
	const updateToken = (UPDATE_TOKEN || '').trim();

	if (!updateToken) {
		return {
			success: false,
			message: "La variable UPDATE_TOKEN n'est pas définie dans le fichier .env.",
			backupExecuted: false
		};
	}

	let backupExecuted = false;
	if (options?.runBackupFirst) {
		const allConfigs = await getAllBackupConfigs();
		const activeConfigs = allConfigs.filter(
			(c) => c.enabled && c.webdavUrl && c.webdavUsername && c.webdavPassword
		);

		for (const cfg of activeConfigs) {
			const backupRes = await executeBackupToCloud(cfg.id);
			if (!backupRes.success) {
				return {
					success: false,
					message: `La sauvegarde préalable "${cfg.name}" a échoué (${backupRes.error}). Mise à jour annulée par sécurité.`,
					backupExecuted: false
				};
			}
			backupExecuted = true;
		}
	}

	const updateEndpoint = `${config.updaterApiUrl}/v1/update`;

	try {
		// On attend 1,5 seconde pour intercepter toute erreur immédiate (401, connexion refusée),
		// puis on rend la main au navigateur avant que Watchtower n'arrête ce conteneur.
		const outcome = await Promise.race([
			fetch(updateEndpoint, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${updateToken}`
				}
			}).then(async (res) => {
				if (!res.ok) {
					const text = await res.text().catch(() => '');
					return {
						type: 'http_error' as const,
						status: res.status,
						detail: text
					};
				}
				return { type: 'completed' as const };
			}),
			new Promise<{ type: 'in_progress' }>((resolve) =>
				setTimeout(() => resolve({ type: 'in_progress' }), 1500)
			)
		]);

		if (outcome.type === 'http_error') {
			return {
				success: false,
				message: `Le service updater a refusé la requête (HTTP ${outcome.status}). Vérifiez que UPDATE_TOKEN est identique sur app et updater.`,
				backupExecuted
			};
		}

		return {
			success: true,
			message:
				'Téléchargement de la nouvelle image et redémarrage du conteneur en cours. La page se rechargera automatiquement dès que la nouvelle version sera prête.',
			backupExecuted
		};
	} catch (err) {
		const detail = err instanceof Error ? err.message : 'Erreur réseau';
		return {
			success: false,
			message: `Impossible de joindre le conteneur updater sur ${config.updaterApiUrl} (${detail}). Vérifiez que le service "updater" tourne bien via docker compose.`,
			backupExecuted
		};
	}
}
