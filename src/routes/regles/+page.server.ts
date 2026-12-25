/**
 * @module routes/regles/+page.server
 * @description Charge les règles d'utilisation et l'identité publique de l'instance.
 */

import type { PageServerLoad } from './$types';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';

export const load: PageServerLoad = async () => {
	const settings = await getInstanceSettings();
	return {
		instanceName: settings.generalSettings.instanceName || 'Sauce et Ail',
		instanceDescription: settings.generalSettings.instanceDescription || '',
		instanceIconUrl: settings.generalSettings.instanceIconUrl || null,
		instanceRules: settings.generalSettings.instanceRules || ''
	};
};
