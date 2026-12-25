/**
 * @module routes/api/admin/appearance/+server
 * @auth Administrateur (assertAdmin)
 * @description Lit la configuration d'apparence et les packs d'icônes par défaut de l'instance.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertAdmin } from '#lib/server/admin.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';

export const GET: RequestHandler = async ({ locals }) => {
	assertAdmin(locals.user);
	const settings = await getInstanceSettings();
	return json({ settings });
};
