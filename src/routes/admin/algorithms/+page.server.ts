/**
 * @module routes/admin/algorithms/+page.server
 * @description Chargement et actions d'administration des serveurs de recommandation (`social_reco`) et du Store d'algorithmes.
 */

import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth.ts';
import {
	addRecoServer,
	backfillPublicPostsToRecoServer,
	deleteRecoServer,
	listRecoServersAdmin,
	syncRecoServerCatalog,
	toggleRecoServerEnabled,
	updateRecoServerEnabledAlgos
} from '#lib/server/reco/index.ts';

export const load: PageServerLoad = async () => {
	const servers = await listRecoServersAdmin();
	const activeAlgosCount = servers
		.filter((s) => s.isEnabled)
		.reduce((acc, s) => {
			const filterSet = s.enabledAlgoIds.length > 0 ? new Set(s.enabledAlgoIds) : null;
			const count = filterSet
				? s.cachedAlgorithms.filter((a) => filterSet.has(a.id)).length
				: s.cachedAlgorithms.length;
			return acc + count;
		}, 0);

	return {
		servers,
		activeAlgosCount
	};
};

export const actions: Actions = {
	addServer: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const name = String(data.get('name') ?? '').trim();
		const baseUrl = String(data.get('baseUrl') ?? '').trim();
		const apiToken = String(data.get('apiToken') ?? '').trim();

		try {
			const created = await addRecoServer({ name, baseUrl, apiToken });
			return {
				success: true,
				message: `Serveur "${created.name}" connecté (${created.cachedAlgorithms.length} algorithme(s) détecté(s)).`
			};
		} catch (err) {
			const message =
				err instanceof Error
					? err.message
					: 'Impossible de connecter le serveur de recommandation.';
			return fail(400, { success: false, message });
		}
	},

	syncServer: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const serverId = String(data.get('serverId') ?? '').trim();
		if (!serverId) {
			return fail(400, { success: false, message: 'Identifiant du serveur manquant.' });
		}

		try {
			const res = await syncRecoServerCatalog(serverId);
			return {
				success: true,
				message: `Catalogue synchronisé pour "${res.summary.name}" (${res.summary.cachedAlgorithms.length} algorithme(s), ${res.postsCount} post(s) indexé(s)).`
			};
		} catch (err) {
			const message =
				err instanceof Error ? err.message : 'Échec de la synchronisation avec le serveur.';
			return fail(400, { success: false, message });
		}
	},

	toggleServer: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const serverId = String(data.get('serverId') ?? '').trim();
		const isEnabled = data.get('isEnabled') === 'true';
		if (!serverId) {
			return fail(400, { success: false, message: 'Identifiant du serveur manquant.' });
		}

		try {
			await toggleRecoServerEnabled(serverId, isEnabled);
			return {
				success: true,
				message: isEnabled
					? 'Serveur de recommandation activé.'
					: 'Serveur de recommandation désactivé.'
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Impossible de modifier le statut.';
			return fail(400, { success: false, message });
		}
	},

	updateAlgos: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const serverId = String(data.get('serverId') ?? '').trim();
		const enabledAlgoIds = data.getAll('enabledAlgoIds').map((v) => String(v));
		if (!serverId) {
			return fail(400, { success: false, message: 'Identifiant du serveur manquant.' });
		}

		try {
			await updateRecoServerEnabledAlgos(serverId, enabledAlgoIds);
			return {
				success: true,
				message: `Sélection du Store enregistrée (${enabledAlgoIds.length} algorithme(s) exposé(s) aux membres).`
			};
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Impossible d'enregistrer la sélection d'algorithmes.";
			return fail(400, { success: false, message });
		}
	},

	backfillPosts: async ({ request, url }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const serverId = String(data.get('serverId') ?? '').trim();
		if (!serverId) {
			return fail(400, { success: false, message: 'Identifiant du serveur manquant.' });
		}

		try {
			const res = await backfillPublicPostsToRecoServer(serverId, url.origin);
			return {
				success: true,
				message: `Indexation initiale terminée : ${res.upserted} publication(s) publique(s) locale(s) envoyée(s) et graphe recalculé.`
			};
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Échec de l'indexation des publications publiques.";
			return fail(400, { success: false, message });
		}
	},

	deleteServer: async ({ request }) => {
		await requireAdmin(request);
		const data = await request.formData();
		const serverId = String(data.get('serverId') ?? '').trim();
		if (!serverId) {
			return fail(400, { success: false, message: 'Identifiant du serveur manquant.' });
		}

		try {
			await deleteRecoServer(serverId);
			return {
				success: true,
				message: 'Serveur de recommandation supprimé.'
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Suppression impossible.';
			return fail(400, { success: false, message });
		}
	}
};
