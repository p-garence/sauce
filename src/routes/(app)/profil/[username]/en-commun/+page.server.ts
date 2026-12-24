import { error, redirect } from '@sveltejs/kit';
import { getUserByUsername } from '#lib/server/users.ts';
import { getMutualFollows } from '#lib/server/follows.ts';
import { isBlockedBidirectional, sanitizeUserForViewer } from '#lib/server/permissions/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const targetUser = await getUserByUsername(params.username);

	if (!targetUser) throw error(404, 'Profil introuvable');
	if (sessionUser.id === targetUser.id)
		throw error(400, 'Impossible de voir les amis en commun avec vous-même');

	if (await isBlockedBidirectional(sessionUser.id, targetUser.id)) {
		throw error(404, 'Profil introuvable');
	}

	if (targetUser.profileVisibility && targetUser.profileVisibility.showFollowers === false) {
		throw error(403, 'Cette liste est privée.');
	}

	const users = await getMutualFollows(sessionUser.id, targetUser.id);

	return {
		profile: sanitizeUserForViewer(targetUser, sessionUser.id),
		users,
		currentUserId: sessionUser.id
	};
};
