/**
 * @module routes/admin/appearance/+page.server
 * @description Contrôleur serveur pour la personnalisation visuelle de l'instance (packs d'icônes et d'émojis officiels).
 */

import type { PageServerLoad } from './$types';
import { assertAdmin } from '#lib/server/admin.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const instanceSettingsData = await getInstanceSettings();

	return {
		instanceSettings: instanceSettingsData
	};
};
