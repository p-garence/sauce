/**
 * @module server/adminSetup
 * @description Services dédiés à l'initialisation de l'instance (/admin-setup) : annuaire vitrine, état des services système et application des réglages initiaux.
 */
import {
	VAPID_PRIVATE_KEY,
	SMTP_HOST,
	MANAGED_HOSTING,
	MANAGED_RECO_URL,
	MANAGED_RECO_TOKEN
} from '$app/env/private';

import { PUBLIC_VAPID_KEY, PUBLIC_VITRINE_URL } from '$app/env/public';

import {
	getInstanceSettings,
	setInstancePublicStatus,
	updateInstanceSettingsSection
} from '#lib/server/instance/instanceSettings.ts';
import { saveInstanceIcon } from '#lib/server/instance/instanceIcon.ts';
import { normalizeInstanceDefaultLocale } from '#lib/i18n/config.ts';
import { sendFriendRequest } from '#lib/server/federation/index.ts';
import { saveBackupConfigItem } from '#lib/server/backup/index.ts';
import { addRecoServer } from '#lib/server/reco/index.ts';

export interface DirectoryNetworkCandidate {
	slug: string;
	displayName: string;
	description: string | null;
	url: string;
	domain: string;
}

export interface AdminSetupEnvironmentStatus {
	pushConfigured: boolean;
	smtpConfigured: boolean;
	isManagedHosting: boolean;
	managedRecoAvailable: boolean;
	managedRecoUrl: string | null;
}

/**
 * Inspecte les variables d'environnement pour afficher l'état VAPID, SMTP et Reco managé dans `/admin-setup`.
 */
export function getAdminSetupEnvironmentStatus(): AdminSetupEnvironmentStatus {
	const hasVapidPublic = Boolean((PUBLIC_VAPID_KEY || process.env.PUBLIC_VAPID_KEY || '').trim());
	const hasVapidPrivate = Boolean(
		(VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY || '').trim()
	);
	const pushConfigured = hasVapidPublic && hasVapidPrivate;
	const smtpConfigured = Boolean((SMTP_HOST || process.env.SMTP_HOST || '').trim());

	const isManagedHosting = (MANAGED_HOSTING || '').trim().toLowerCase() === 'true';
	const managedRecoUrl = (MANAGED_RECO_URL || '').trim();
	const managedRecoToken = (MANAGED_RECO_TOKEN || '').trim();
	const managedRecoAvailable = Boolean(managedRecoUrl && managedRecoToken);

	return {
		pushConfigured,
		smtpConfigured,
		isManagedHosting,
		managedRecoAvailable,
		managedRecoUrl: managedRecoAvailable ? managedRecoUrl : null
	};
}

/**
 * Récupère la liste des instances publiques depuis `/api/directory` de la vitrine (timeout 3s, repli silencieux).
 */
export async function fetchVitrineDirectory(
	localDomain: string
): Promise<DirectoryNetworkCandidate[]> {
	const rawVitrineUrl = (PUBLIC_VITRINE_URL || '').trim();

	if (!rawVitrineUrl) return [];

	try {
		const endpoint = `${rawVitrineUrl.replace(/\/+$/, '')}/api/directory`;
		const res = await fetch(endpoint, {
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(3000)
		});
		if (!res.ok) return [];

		const payload = (await res.json()) as { instances?: DirectoryNetworkCandidate[] };
		const list = Array.isArray(payload.instances) ? payload.instances : [];
		return list.filter(
			(item) =>
				typeof item?.domain === 'string' &&
				item.domain.trim().length > 0 &&
				item.domain.trim().toLowerCase() !== localDomain.toLowerCase()
		);
	} catch {
		return [];
	}
}

/**
 * Applique en best-effort la configuration initiale de l'instance (étapes 2 à 5 de `/admin-setup`).
 * Aucune erreur réseau externe (instance amie ou serveur reco indisponible) ne bloque la finalisation.
 */
export async function applyInitialInstanceConfig(
	formData: FormData,
	origin: string
): Promise<void> {
	// Étape 2 : Identité (icône, nom, description, règles)
	try {
		const currentGeneral = (await getInstanceSettings()).generalSettings;
		const rawName = ((formData.get('instanceName') as string) || '').trim();
		const rawDescription = ((formData.get('instanceDescription') as string) || '').trim();
		const rawRules = ((formData.get('instanceRules') as string) || '').trim();
		const defaultLocale = normalizeInstanceDefaultLocale(
			(formData.get('defaultLocale') as string) || currentGeneral.defaultLocale
		);
		const iconFile = formData.get('instanceIcon');

		let instanceIconUrl = currentGeneral.instanceIconUrl ?? null;
		if (iconFile instanceof File && iconFile.size > 0) {
			try {
				instanceIconUrl = await saveInstanceIcon(iconFile);
			} catch (iconErr) {
				console.warn('[AdminSetup] Icône ignorée :', iconErr);
			}
		}

		await updateInstanceSettingsSection('generalSettings', {
			...currentGeneral,
			instanceName:
				rawName.length >= 2 && rawName.length <= 80 ? rawName : currentGeneral.instanceName,
			instanceDescription: rawDescription
				? rawDescription.slice(0, 300)
				: currentGeneral.instanceDescription,
			instanceRules: rawRules.slice(0, 8000),
			defaultLocale,
			instanceIconUrl
		});
	} catch (err) {
		console.warn('[AdminSetup] Identité non appliquée :', err);
	}

	// Étape 3 : Visibilité (publique / privée) et demandes d'amitié
	const visibilityMode = ((formData.get('visibilityMode') as string) || 'public').trim();
	const isPublicInstance = visibilityMode !== 'private';
	try {
		await setInstancePublicStatus(isPublicInstance);
	} catch (err) {
		console.warn('[AdminSetup] Statut public/privé non appliqué :', err);
	}

	if (isPublicInstance) {
		const friendDomains = formData
			.getAll('friendDomains')
			.map((v) => String(v).trim())
			.filter(Boolean)
			.slice(0, 20);

		await Promise.allSettled(
			friendDomains.map((rawDomain) => sendFriendRequest({ rawDomain, fallbackOrigin: origin }))
		);
	}

	// Étape 4 : Sauvegardes automatiques WebDAV (si activées)
	const backupEnabled = formData.get('backupEnabled') === 'true';
	if (backupEnabled) {
		const backupName = ((formData.get('backupName') as string) || 'Sauvegarde Cloud').trim();
		const webdavUrl = ((formData.get('webdavUrl') as string) || '').trim();
		const webdavUsername = ((formData.get('webdavUsername') as string) || '').trim();
		const webdavPassword = ((formData.get('webdavPassword') as string) || '').trim();
		const rawFreq = ((formData.get('backupFrequency') as string) || 'daily').trim();
		const frequency: 'daily' | 'weekly' | 'manual' =
			rawFreq === 'weekly' || rawFreq === 'manual' ? rawFreq : 'daily';
		const retentionCount = Math.max(
			1,
			parseInt(((formData.get('backupRetention') as string) || '7').trim(), 10) || 7
		);

		if (webdavUrl && webdavUsername && webdavPassword) {
			try {
				await saveBackupConfigItem({
					name: backupName,
					enabled: true,
					webdavUrl,
					webdavUsername,
					webdavPassword,
					frequency,
					retentionCount,
					chunkSizeMb: 10
				});
			} catch (err) {
				console.warn('[AdminSetup] Configuration WebDAV ignorée :', err);
			}
		}
	}

	// Étape 5 : Algorithmes de recommandation (uniquement en mode public)
	const recoEnabled = isPublicInstance && formData.get('recoEnabled') === 'true';
	if (recoEnabled) {
		const recoMode = ((formData.get('recoMode') as string) || 'custom').trim();
		const managedUrl = (MANAGED_RECO_URL || '').trim();
		const managedToken = (MANAGED_RECO_TOKEN || '').trim();

		if (recoMode === 'managed' && managedUrl && managedToken) {
			try {
				await addRecoServer({
					name: 'Serveur Sauce et Ail (inclus)',
					baseUrl: managedUrl,
					apiToken: managedToken
				});
			} catch (err) {
				console.warn('[AdminSetup] Connexion au moteur managé ignorée :', err);
			}
		} else {
			const recoName = ((formData.get('recoName') as string) || 'Serveur de recommandation').trim();
			const recoUrl = ((formData.get('recoUrl') as string) || '').trim();
			const recoToken = ((formData.get('recoToken') as string) || '').trim();
			if (recoUrl && recoToken) {
				try {
					await addRecoServer({
						name: recoName,
						baseUrl: recoUrl,
						apiToken: recoToken
					});
				} catch (err) {
					console.warn('[AdminSetup] Connexion au moteur personnalisé ignorée :', err);
				}
			}
		}
	}
}
