import { error } from '@sveltejs/kit';
import { requireSession } from '$lib/server/auth';
import { isBlockedBidirectional } from '$lib/server/permissions';
import { getProfilePosts } from '$lib/server/posts';
import { encodeCursor } from '$lib/server/cursor';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { findOrResolveUserByUsername } from '$lib/server/federation';
import type { PageServerLoad } from './$types';
import type { PostSortMode } from '$lib/types';

export const load: PageServerLoad = async ({ request, params, url }) => {
	const session = await requireSession(request);

	const targetUser = await findOrResolveUserByUsername(params.username, {
		fallbackOrigin: url.origin
	});

	if (!targetUser) throw error(404, 'Utilisateur introuvable');

	if (
		session.user.id !== targetUser.id &&
		(await isBlockedBidirectional(session.user.id, targetUser.id))
	) {
		throw error(404, 'Utilisateur introuvable');
	}

	const sortMode = (url.searchParams.get('sort') as PostSortMode) || 'chrono';
	const startFromPostId = url.searchParams.get('post');

	const settings = await getInstanceSettings();
	const result = await getProfilePosts(
		session.user.id,
		targetUser.id,
		settings.performanceSettings.postsPerScroll,
		null,
		sortMode,
		{ fallbackOrigin: url.origin, startFromPostId }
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
