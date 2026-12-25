import { json } from '@sveltejs/kit';
import { getOptionalSession } from '#lib/server/auth.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { checkFollowStatus } from '#lib/server/follows.ts';
import {
	isBlockedBidirectional,
	isUserProfilePublic,
	sanitizeUserForViewer
} from '#lib/server/permissions/index.ts';
import { getUserByUsername } from '#lib/server/users.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	const session = await getOptionalSession(request);
	const settings = await getInstanceSettings();

	if (!session && !settings.privacySettings.isPublicInstance) {
		return json({ error: 'Authentification requise' }, { status: 401 });
	}

	const targetUsername = params.username;

	try {
		const targetUser = await getUserByUsername(targetUsername);

		if (!targetUser || targetUser.isBanned) {
			return json({ error: 'Utilisateur introuvable' }, { status: 404 });
		}

		const viewerId = session?.user?.id ?? null;
		const isOwnProfile = viewerId === targetUser.id;
		const isPublicProfile = isUserProfilePublic(targetUser.profileVisibility);

		if (!viewerId && !isPublicProfile) {
			return json({ error: 'Utilisateur introuvable' }, { status: 404 });
		}

		if (viewerId && !isOwnProfile) {
			const blocked = await isBlockedBidirectional(viewerId, targetUser.id);
			if (blocked) {
				return json({ error: 'Utilisateur introuvable' }, { status: 404 });
			}
		}

		let isFollowing = false;
		if (viewerId && !isOwnProfile && !isPublicProfile) {
			isFollowing = (await checkFollowStatus(viewerId, targetUser.id)).isFollowing;
		}

		const isLocked = !isOwnProfile && !isPublicProfile && !isFollowing;
		const sanitized = sanitizeUserForViewer(targetUser, viewerId, { isFollowing });
		const vis = sanitized.profileVisibility as Record<string, boolean> | undefined;

		return json({
			user: {
				id: targetUser.id,
				username: targetUser.username,
				name: targetUser.name,
				image: targetUser.image,
				createdAt: targetUser.createdAt,
				bio: isLocked ? null : (sanitized.bio ?? null),
				site: isLocked ? null : (sanitized.site ?? null),
				age: isLocked ? null : (sanitized.age ?? null),
				genre: isLocked ? null : (sanitized.genre ?? null),
				contactEmail: isLocked ? null : (sanitized.contactEmail ?? null),
				followersCount:
					!isLocked && (isOwnProfile || vis?.showFollowers !== false)
						? targetUser.followersCount
						: null,
				followingCount:
					!isLocked && (isOwnProfile || vis?.showFollowing !== false)
						? targetUser.followingCount
						: null
			}
		});
	} catch (error) {
		console.error('Erreur get user by username:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};
