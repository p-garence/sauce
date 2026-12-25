import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getPublicChronologicalPosts } from '#lib/server/posts/index.ts';
import { decodeCursor, encodeCursor } from '#lib/server/cursor.ts';
import { clampLimit } from '#lib/constants.ts';

export const GET: RequestHandler = async ({ url }) => {
	const settings = await getInstanceSettings();
	if (!settings.privacySettings.isPublicInstance) {
		return json({ error: 'Cette instance est privée.' }, { status: 401 });
	}

	const limit = clampLimit(
		url.searchParams.get('limit'),
		settings.performanceSettings.postsPerScroll,
		settings.performanceSettings.maxPostsPerRequest
	);
	const cursor = decodeCursor(url.searchParams.get('cursor'));

	const result = await getPublicChronologicalPosts(limit, cursor);
	return json({
		posts: result.posts,
		nextCursor: encodeCursor(result.nextCursor)
	});
};
