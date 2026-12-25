/**
 * @module routes/admin/storage/+page.server
 * @description Contrôleur serveur pour la gestion du stockage serveur, médias et fichiers orphelins.
 */

import { fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { assertAdmin, assertOwner } from '#lib/server/admin.ts';
import { isOwner } from '#lib/permissions/roles.ts';
import {
	getServerAppStorageStats,
	getOrphanMedia,
	deleteOrphanMedia,
	getInstanceStorageQuotaConfig,
	invalidateStorageUsageCache
} from '#lib/server/media/index.ts';
import {
	getInstanceSettings,
	updateInstanceSettingsSection
} from '#lib/server/instance/instanceSettings.ts';

const GB = 1024 * 1024 * 1024;
const MAX_SELF_HOSTED_QUOTA_GB = 100_000;

function getErrorMessage(err: unknown): string {
	return err instanceof Error ? err.message : 'Une erreur est survenue';
}

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const [serverStorage, orphanStats] = await Promise.all([
		getServerAppStorageStats(),
		getOrphanMedia()
	]);

	return {
		serverStorage: {
			...serverStorage,
			canEditQuota: serverStorage.canEditQuota && isOwner(locals.user?.role)
		},
		orphans: orphanStats
	};
};

export const actions: Actions = {
	cleanupOrphans: async ({ locals }) => {
		assertAdmin(locals.user);
		try {
			const res = await deleteOrphanMedia();
			return { success: true, count: res.deletedCount, freedBytes: res.freedBytes };
		} catch (err) {
			return fail(500, { message: getErrorMessage(err) });
		}
	},

	updateInstanceQuota: async ({ locals, request }) => {
		assertOwner(locals.user);
		const quotaConfig = await getInstanceStorageQuotaConfig();
		if (!quotaConfig.canEditQuota) {
			return fail(403, {
				quotaError: quotaConfig.isManagedHosting
					? "Le quota d'espace disque est géré par l'hébergeur et ne peut pas être modifié ici."
					: "Le quota d'espace disque est verrouillé par la variable d'environnement INSTANCE_STORAGE_QUOTA_GB."
			});
		}

		const formData = await request.formData();
		const mode = String(formData.get('mode') ?? 'custom');
		const rawGb = String(formData.get('quotaGb') ?? '').trim();

		let nextQuotaBytes: number | null = null;
		if (mode !== 'unlimited' && rawGb !== '') {
			const parsedGb = Number(rawGb.replace(',', '.'));
			if (!Number.isFinite(parsedGb) || parsedGb < 1 || parsedGb > MAX_SELF_HOSTED_QUOTA_GB) {
				return fail(400, {
					quotaError: `Veuillez saisir une limite valide entre 1 Go et ${MAX_SELF_HOSTED_QUOTA_GB} Go.`
				});
			}
			nextQuotaBytes = Math.round(parsedGb * GB);
		}

		try {
			const currentSettings = await getInstanceSettings();
			await updateInstanceSettingsSection('mediaSettings', {
				...currentSettings.mediaSettings,
				instanceStorageQuotaBytes: nextQuotaBytes
			});
			invalidateStorageUsageCache();
			return {
				quotaSuccess: true,
				quotaMessage:
					nextQuotaBytes === null
						? "Quota d'instance réinitialisé en mode illimité (espace disque total du serveur)."
						: `Plafond d'espace disque de l'instance enregistré (${Math.round((nextQuotaBytes / GB) * 10) / 10} Go).`
			};
		} catch (err) {
			return fail(500, { quotaError: getErrorMessage(err) });
		}
	}
};
