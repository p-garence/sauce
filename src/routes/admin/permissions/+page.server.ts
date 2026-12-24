/**
 * @module routes/admin/permissions/+page.server
 * @description Contrôleur serveur de gestion des permissions et des privilèges d'accès.
 */

import type { PageServerLoad } from './$types';
import { assertAdmin, getAdminRoleDistribution } from '#lib/server/admin.ts';

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const roleDistribution = await getAdminRoleDistribution();

	return {
		roleDistribution
	};
};
