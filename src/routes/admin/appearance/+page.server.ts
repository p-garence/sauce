/**
 * @module routes/admin/appearance/+page.server
 * @description Contrôleur serveur pour la personnalisation visuelle de l'instance (packs d'icônes et d'émojis officiels).
 */

import type { PageServerLoad } from './$types';
import { assertAdmin } from '$lib/server/admin';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { getPublishedIconSets } from '$lib/server/icons';
import { getPublishedEmojiSets } from '$lib/server/emojis';

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const [instanceSettingsData, publishedIconSets, publishedEmojiSets] = await Promise.all([
		getInstanceSettings(),
		getPublishedIconSets(),
		getPublishedEmojiSets()
	]);

	return {
		instanceSettings: instanceSettingsData,
		publishedIconSets,
		publishedEmojiSets
	};
};
