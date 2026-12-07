import { error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { user as userTable } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { checkFollowStatus, getFollowers } from '$lib/server/follows';
import {
	isBlockedBidirectional,
	isUserProfilePublic,
	sanitizeUserForViewer
} from '$lib/server/permissions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { sessionUser } = await parent();

	const targetUser = await db.query.user.findFirst({
		where: eq(userTable.username, params.username)
	});

	if (!targetUser) throw error(404, 'Profil introuvable');

	const isOwnProfile = sessionUser.id === targetUser.id;
	if (!isOwnProfile && (await isBlockedBidirectional(sessionUser.id, targetUser.id))) {
		throw error(404, 'Profil introuvable');
	}

	const visibility = targetUser.profileVisibility;

	// Sécurité : Vérification de la vie privée (profil privé ou liste masquée)
	if (!isOwnProfile) {
		if (!isUserProfilePublic(visibility)) {
			const status = await checkFollowStatus(sessionUser.id, targetUser.id);
			if (!status.isFollowing) {
				throw error(403, 'Ce profil est privé.');
			}
		}
		if (visibility && visibility.showFollowers === false) {
			throw error(403, "Cette liste d'abonnés est privée.");
		}
	}

	const followersList = await getFollowers(targetUser.id);

	return {
		profile: sanitizeUserForViewer(targetUser, sessionUser.id, { isFollowing: true }),
		users: followersList,
		currentUserId: sessionUser.id
	};
};
