import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '$lib/server/auth';
import { getInstanceSettings, updateInstanceSettingsSection } from '$lib/server/instanceSettings';
import {
	getInstanceStorageQuotaConfig,
	getCachedDataDiskUsage,
	invalidateStorageUsageCache,
	formatBytes
} from '$lib/server/media';
import {
	acceptIncomingFriendRequest,
	blockFederatedInstance,
	deleteInstance,
	evictMediaCacheIfNeeded,
	getFederationCacheConfig,
	getFederationMediaCacheStats,
	getInstances,
	getLocalInstanceManifest,
	getOutboxStats,
	normalizeFederationSettings,
	pingFederatedInstance,
	purgeFederationMediaCache,
	purgeRemoteFeedCache,
	retryFailedOutboxEvents,
	revokeFriendship,
	sendFriendRequest,
	syncAllFriendDirectories,
	unblockFederatedInstance
} from '$lib/server/federation';

export const load: PageServerLoad = async ({ url }) => {
	const [settings, manifest, instances, cacheConfig, mediaCacheStats, outboxStats] =
		await Promise.all([
			getInstanceSettings(),
			getLocalInstanceManifest(url.origin),
			getInstances(),
			getFederationCacheConfig(),
			getFederationMediaCacheStats(),
			getOutboxStats()
		]);

	return {
		manifest,
		isPublicInstance: settings.privacySettings.isPublicInstance !== false,
		federationEnabled: Boolean(settings.federationSettings?.enabled),
		instances,
		cacheConfig,
		mediaCacheStats,
		outboxStats
	};
};

export const actions: Actions = {
	toggleFederation: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const enabled = data.get('enabled') === 'true';

		const settings = await getInstanceSettings();
		if (enabled && !settings.privacySettings.isPublicInstance) {
			return fail(400, {
				success: false,
				message: "Impossible d'activer la fédération tant que l'instance est en mode privé."
			});
		}

		await updateInstanceSettingsSection('federationSettings', { enabled });
		return {
			success: true,
			message: enabled ? 'Fédération activée.' : 'Fédération désactivée.'
		};
	},

	addFriend: async ({ request, url }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const domain = String(data.get('domain') ?? '').trim();

		if (!domain) {
			return fail(400, { success: false, message: 'Veuillez saisir un nom de domaine.' });
		}

		try {
			const record = await sendFriendRequest({ rawDomain: domain, fallbackOrigin: url.origin });
			return {
				success: true,
				message:
					record.friendshipStatus === 'accepted'
						? `Amitié confirmée avec ${record.displayName || record.domain}.`
						: `Demande d'amitié envoyée à ${record.displayName || record.domain}.`
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : "Erreur lors de la demande d'amitié.";
			return fail(400, { success: false, message });
		}
	},

	acceptFriend: async ({ request, url }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			const updated = await acceptIncomingFriendRequest({
				instanceId,
				fallbackOrigin: url.origin
			});
			return {
				success: true,
				message: `Vous êtes désormais ami avec ${updated.displayName || updated.domain}.`
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : "Impossible d'accepter la demande.";
			return fail(400, { success: false, message });
		}
	},

	revokeFriend: async ({ request, url }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			const updated = await revokeFriendship({ instanceId, fallbackOrigin: url.origin });
			return {
				success: true,
				message: `Relation d'amitié mise à jour pour ${updated.displayName || updated.domain}.`
			};
		} catch (err) {
			const message =
				err instanceof Error ? err.message : 'Impossible de mettre à jour la relation.';
			return fail(400, { success: false, message });
		}
	},

	pingInstance: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			const updated = await pingFederatedInstance(instanceId);
			if (updated.lastError) {
				return fail(400, {
					success: false,
					message: `Échec du ping vers ${updated.domain} : ${updated.lastError}`
				});
			}
			return {
				success: true,
				message: `${updated.displayName || updated.domain} est joignable (protocole ${updated.protocolVersion || '1.0'}).`
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Erreur lors du test de connexion.';
			return fail(400, { success: false, message });
		}
	},

	blockInstance: async ({ request, url }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			const updated = await blockFederatedInstance({ instanceId, fallbackOrigin: url.origin });
			return {
				success: true,
				message: `L'instance ${updated.domain} a été bloquée.`
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Impossible de bloquer cette instance.';
			return fail(400, { success: false, message });
		}
	},

	unblockInstance: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			const updated = await unblockFederatedInstance(instanceId);
			return {
				success: true,
				message: `L'instance ${updated.domain} a été débloquée.`
			};
		} catch (err) {
			const message =
				err instanceof Error ? err.message : 'Impossible de débloquer cette instance.';
			return fail(400, { success: false, message });
		}
	},

	deleteInstance: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const instanceId = String(data.get('instanceId') ?? '');
		if (!instanceId) return fail(400, { success: false, message: 'Instance manquante.' });

		try {
			await deleteInstance(instanceId);
			return { success: true, message: 'Instance supprimée de la liste.' };
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Suppression impossible.';
			return fail(400, { success: false, message });
		}
	},

	updateCacheSettings: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const current = await getInstanceSettings();

		const rawStrategy = String(data.get('feedCacheStrategy') ?? 'memory');
		const feedCacheStrategy = rawStrategy === 'db' ? 'db' : 'memory';
		const mediaCacheMaxMb = Number(data.get('mediaCacheMaxMb') ?? 512);
		const mediaCacheMaxBytes = Number.isFinite(mediaCacheMaxMb)
			? Math.max(0, Math.round(mediaCacheMaxMb)) * 1024 * 1024
			: current.federationSettings.mediaCacheMaxBytes;

		const normalized = normalizeFederationSettings({
			enabled: current.federationSettings.enabled,
			feedCacheStrategy,
			feedCacheTtlSeconds: Number(data.get('feedCacheTtlSeconds')),
			directorySyncIntervalMinutes: Number(data.get('directorySyncIntervalMinutes')),
			remoteFetchTimeoutMs: Number(data.get('remoteFetchTimeoutMs')),
			mediaCacheMaxBytes,
			mediaCacheTtlHours: Number(data.get('mediaCacheTtlHours'))
		});

		// Vérification vis-à-vis du quota d'espace global de l'instance (le cache fédération est réservé dedans)
		const quotaConfig = await getInstanceStorageQuotaConfig();
		if (quotaConfig.quotaBytes !== null && normalized.mediaCacheMaxBytes > 0) {
			const diskUsage = await getCachedDataDiskUsage(true);
			const maxAllowedForCache = Math.max(
				0,
				quotaConfig.quotaBytes - (diskUsage.uploadsBytes + diskUsage.backupsBytes)
			);
			if (normalized.mediaCacheMaxBytes > maxAllowedForCache) {
				return fail(400, {
					success: false,
					message: `Impossible de réserver ${formatBytes(normalized.mediaCacheMaxBytes)} pour le cache fédération : espace disponible dans le quota de l'instance = ${formatBytes(maxAllowedForCache)} (quota total : ${formatBytes(quotaConfig.quotaBytes)}).`
				});
			}
		}

		await updateInstanceSettingsSection('federationSettings', normalized);

		if (normalized.mediaCacheMaxBytes === 0) {
			await purgeFederationMediaCache().catch(() => {});
		} else {
			await evictMediaCacheIfNeeded({
				maxBytes: normalized.mediaCacheMaxBytes,
				ttlMs: normalized.mediaCacheTtlHours * 3600 * 1000
			}).catch(() => {});
		}
		invalidateStorageUsageCache();

		return {
			success: true,
			message: `Stratégie de cache enregistrée (${normalized.feedCacheStrategy === 'db' ? 'PostgreSQL' : 'RAM'}, TTL ${normalized.feedCacheTtlSeconds}s).`
		};
	},

	syncDirectories: async ({ request, url }) => {
		await requireAdmin(request);
		const res = await syncAllFriendDirectories({ force: true, fallbackOrigin: url.origin });
		if (res.skipped) {
			return fail(400, {
				success: false,
				message: "Activez d'abord la fédération pour synchroniser les annuaires."
			});
		}
		const totalProfiles = res.results.reduce((acc, r) => acc + r.syncedCount, 0);
		const errors = res.results.filter((r) => r.error);

		if (errors.length > 0) {
			return fail(400, {
				success: false,
				message: `Synchronisation partielle (${totalProfiles} profils). Erreurs : ${errors.map((e) => `${e.domain}: ${e.error}`).join(' ; ')}`
			});
		}

		return {
			success: true,
			message: `Annuaires synchronisés (${res.results.length} instance(s) amie(s), ${totalProfiles} profil(s) public(s)).`
		};
	},

	purgeCaches: async ({ request }) => {
		await requireAdmin(request);
		await Promise.all([purgeRemoteFeedCache(), purgeFederationMediaCache()]);
		return {
			success: true,
			message: 'Caches des flux distants et médias inter-instances vidés.'
		};
	},

	retryOutbox: async ({ request }) => {
		await requireAdmin(request);
		const count = await retryFailedOutboxEvents();
		return {
			success: true,
			message:
				count > 0
					? `${count} événement(s) en échec remis en file d'envoi.`
					: 'Aucun événement en échec à relancer.'
		};
	}
};
