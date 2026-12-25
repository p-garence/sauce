/**
 * @module routes/api/admin/posts/+server
 * @auth Administrateur (requireApiAdmin)
 * @description Liste paginée des publications de l'instance pour la console de modération.
 */

import { json } from '@sveltejs/kit';
import { requireApiAdmin } from '#lib/server/auth.ts';
import { getAdminPosts } from '#lib/server/admin.ts';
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
		const result = await getAdminPosts({
			limit,
			cursor: cursorData,
			adminUserId: session.user.id
		});

		return json({
			posts: result.posts,
			nextCursor: encodeCursor(result.nextCursor)
		});
	} catch (error) {
		console.error('Erreur get admin posts:', error);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
