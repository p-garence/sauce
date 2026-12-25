import { json } from '@sveltejs/kit';
import { getOptionalSession } from '#lib/server/auth.ts';
import { getPostsByTag } from '#lib/server/tags.ts';
import { decodeCursor, encodeCursor } from '#lib/server/cursor.ts';
import type { RequestHandler } from './$types';
import type { PostSortMode } from '#lib/types/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { clampLimit } from '#lib/constants.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await getOptionalSession(request);
	const settings = await getInstanceSettings();

	if (!session && !settings.privacySettings.isPublicInstance) {
		return json({ error: 'Authentification requise' }, { status: 401 });
	}

	const tag = url.searchParams.get('tag');
	if (!tag) {
		return json({ error: 'Tag manquant' }, { status: 400 });
	}

	const sort = (url.searchParams.get('sort') as PostSortMode) || 'chrono';
	const numberOfPost = clampLimit(
		url.searchParams.get('numberOfPost'),
		settings.performanceSettings.postsPerGrid,
		settings.performanceSettings.maxPostsPerRequest
	);
	const cursorStr = url.searchParams.get('cursor');
	const cursorData = decodeCursor(cursorStr);

	try {
		const result = await getPostsByTag(
			tag,
			session?.user?.id ?? null,
			numberOfPost,
			sort,
			cursorData
		);

		return json({
			posts: result.posts,
			nextCursor: encodeCursor(result.nextCursor),
			tag: result.tag
		});
	} catch (error) {
		console.error('Erreur API tag-posts:', error);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
