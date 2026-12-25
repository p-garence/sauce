import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';
import { searchPosts } from '#lib/server/posts/index.ts';
import { decodeCursor, encodeCursor } from '#lib/server/cursor.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { clampLimit } from '#lib/constants.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const settings = await getInstanceSettings();
	const viewerId = session.user.id;

	const q = url.searchParams.get('q') || '';
	const sort = (url.searchParams.get('sort') as 'chrono' | 'popular' | 'popular_week') || 'chrono';

	const cursorStr = url.searchParams.get('cursor');
	const cursor = decodeCursor(cursorStr);

	const limit = clampLimit(
		url.searchParams.get('limit'),
		settings.performanceSettings.postsPerGrid,
		settings.performanceSettings.maxPostsPerRequest
	);

	try {
		const { posts, nextCursor } = await searchPosts(viewerId, q, sort, limit, cursor);

		return json({
			posts,
			nextCursor: encodeCursor(nextCursor)
		});
	} catch (error) {
		console.error('Erreur search-posts:', error);
		return json({ error: 'Erreur recherche posts' }, { status: 500 });
	}
};
