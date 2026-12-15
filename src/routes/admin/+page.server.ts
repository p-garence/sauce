/**
 * @module routes/admin/+page.server
 * @description Contrôleur serveur du tableau de bord d'administration (statistiques et état général de l'instance).
 */

import type { PageServerLoad } from './$types';
import { assertAdmin, getAdminStats } from '$lib/server/admin';
import { getOrphanMedia, getServerAppStorageStats } from '$lib/server/media';

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const [stats, orphanStats, serverStorage] = await Promise.all([
		getAdminStats(),
		getOrphanMedia(),
		getServerAppStorageStats()
	]);

	return {
		stats,
		orphans: orphanStats,
		serverStorage,
		totalUsers: stats.totalUsers
	};
};
