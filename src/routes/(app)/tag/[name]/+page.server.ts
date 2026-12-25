import { redirect } from '@sveltejs/kit';
import { getPostsByTag } from '#lib/server/tags.ts';
import { encodeCursor } from '#lib/server/cursor.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { PageServerLoad } from './$types';
import type { PostSortMode } from '#lib/types/index.ts';

export const load: PageServerLoad = async ({ params, url, parent }) => {
	const { sessionUser } = await parent();
	const settings = await getInstanceSettings();
	if (!sessionUser && !settings.privacySettings.isPublicInstance) {
		throw redirect(302, '/login');
	}
	const tagName = decodeURIComponent(params.name);
	const sortMode = (url.searchParams.get('sort') as PostSortMode) || 'chrono';

	const result = await getPostsByTag(
		tagName,
		sessionUser?.id ?? null,
		settings.performanceSettings.postsPerGrid,
		sortMode,
		null
	);

	return {
		tagName,
		tag: result.tag,
		posts: result.posts,
		sortMode,
		postsCursor: encodeCursor(result.nextCursor)
	};
};
