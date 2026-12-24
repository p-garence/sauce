import { error, redirect } from '@sveltejs/kit';
import { getUserByUsername } from '#lib/server/users.ts';
import { checkFollowStatus, getFollowing } from '#lib/server/follows.ts';
import {
	isBlockedBidirectional,
	isUserProfilePublic,
	sanitizeUserForViewer
} from '#lib/server/permissions/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const targetUser = await getUserByUsername(params.username);

	if (!targetUser) throw error(404, 'Profil introuvable');

	const isOwnProfile = sessionUser.id === targetUser.id;
	if (!isOwnProfile && (await isBlockedBidirectional(sessionUser.id, targetUser.id))) {
		throw error(404, 'Profil introuvable');
	}

	const visibility = targetUser.profileVisibility;

	// Vérification : profil privé ou abonnements cachés
	if (!isOwnProfile) {
		if (!isUserProfilePublic(visibility)) {
			const status = await checkFollowStatus(sessionUser.id, targetUser.id);
			if (!status.isFollowing) {
				throw error(403, 'Ce profil est privé.');
			}
		}
		if (visibility && visibility.showFollowing === false) {
			throw error(403, "Cette liste d'abonnements est privée.");
		}
	}

	const followingList = await getFollowing(targetUser.id);

	return {
		profile: sanitizeUserForViewer(targetUser, sessionUser.id, { isFollowing: true }),
		users: followingList,
		currentUserId: sessionUser.id
	};
};
