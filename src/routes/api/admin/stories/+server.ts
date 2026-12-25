/**
 * @module routes/api/admin/stories/+server
 * @auth Administrateur (requireApiAdmin)
 * @description Liste paginée des stories actives pour la modération (hors archives privées).
 */

import { json } from '@sveltejs/kit';
import { requireApiAdmin } from '#lib/server/auth.ts';
import { getAdminStories } from '#lib/server/admin.ts';
import { decodeCursor, encodeCursor } from '#lib/server/cursor.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { clampLimit } from '#lib/constants.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiAdmin(request);
	const settings = await getInstanceSettings();

	const cursorStr = url.searchParams.get('cursor');
	const cursorData = decodeCursor(cursorStr);
	const limit = clampLimit(
		url.searchParams.get('limit'),
		settings.performanceSettings.adminItemsPerPage,
		settings.performanceSettings.maxPostsPerRequest
	);

	try {
		const result = await getAdminStories({
			limit,
			cursor: cursorData,
			adminUserId: session.user.id
		});

		return json({
			stories: result.stories,
			nextCursor: encodeCursor(result.nextCursor)
		});
	} catch (error) {
		console.error('Erreur get admin stories:', error);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
