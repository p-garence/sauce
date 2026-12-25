import { error, redirect } from '@sveltejs/kit';
import { getUserByUsername } from '#lib/server/users.ts';
import { getLikedPosts } from '#lib/server/posts/index.ts';
import { encodeCursor } from '#lib/server/cursor.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { PageServerLoad } from './$types';
import type { PostSortMode } from '#lib/types/index.ts';

export const load: PageServerLoad = async ({ params, parent, url }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const targetUser = await getUserByUsername(params.username);

	if (!targetUser) throw error(404, 'Utilisateur introuvable');
	if (sessionUser.id !== targetUser.id) {
		throw error(403, 'Accès refusé : les publications aimées sont privées.');
	}

	const sortMode = (url.searchParams.get('sort') as PostSortMode) || 'chrono';
	const startFromPostId = url.searchParams.get('post');

	const settings = await getInstanceSettings();
	const result = await getLikedPosts(
		sessionUser.id,
		targetUser.id,
		settings.performanceSettings.postsPerScroll,
		null,
		{ startFromPostId }
	);

	return {
		profile: {
			id: targetUser.id,
			username: targetUser.username,
			name: targetUser.name,
			image: targetUser.image
		},
		sortMode,
		initialPosts: result.posts,
		initialCursor: encodeCursor(result.nextCursor)
	};
};
