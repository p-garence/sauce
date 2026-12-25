import { error } from '@sveltejs/kit';
import { getLikedPosts, getProfilePosts } from '#lib/server/posts/index.ts';
import {
	checkFollowStatus,
	getMutualFollowsCount,
	getPendingFollowCount
} from '#lib/server/follows.ts';
import { encodeCursor } from '#lib/server/cursor.ts';
import { getUserStoryBundle } from '#lib/server/stories/index.ts';
import {
	isBlockedBidirectional,
	isUserProfilePublic,
	sanitizeUserForViewer
} from '#lib/server/permissions/index.ts';
import { ensureSystemUser } from '#lib/server/admin.ts';
import { findOrResolveUserByUsername } from '#lib/server/federation/index.ts';
import type { PageServerLoad } from './$types';
import type { PostData } from '#lib/types/index.ts';
import type { CursorData } from '#lib/server/cursor.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { PostSortMode } from '#lib/types/index.ts';

export const load: PageServerLoad = async ({ params, url, parent }) => {
	// 1. On récupère la session depuis le layout (peut être null pour un visiteur anonyme)
	const { sessionUser } = await parent();
	const currentUser = sessionUser ?? null;
	const targetUsername = params.username.trim().replace(/^@+/, '');
	const sortMode = (url.searchParams.get('sort') as PostSortMode) || 'chrono';

	if (targetUsername === 'serveur') {
		await ensureSystemUser();
	}

	const profileUser = await findOrResolveUserByUsername(targetUsername, {
		fallbackOrigin: url.origin
	});

	if (!profileUser) throw error(404, 'Profil introuvable');

	const isOwnProfile = Boolean(currentUser && currentUser.id === profileUser.id);
	if (
		currentUser &&
		!isOwnProfile &&
		(await isBlockedBidirectional(currentUser.id, profileUser.id))
	) {
		throw error(404, 'Profil introuvable');
	}

	let isFollowing = false;
	let isPending = false;

	if (currentUser && !isOwnProfile) {
		const status = await checkFollowStatus(currentUser.id, profileUser.id);
		isFollowing = status.isFollowing;
		isPending = status.isPending;
	}

	const isPrivateProfile = !isUserProfilePublic(profileUser.profileVisibility);
	const isLocked = isPrivateProfile && !isOwnProfile && !isFollowing;

	const getMutuals = async () => {
		if (!currentUser || isOwnProfile || isLocked) return 0;
		return getMutualFollowsCount(currentUser.id, profileUser.id);
	};

	const sanitizedProfile = sanitizeUserForViewer(profileUser, currentUser?.id, { isFollowing });
	const settings = await getInstanceSettings();

	// 2. On récupère les publications (locales ou distantes hybrides matérialisées + flux ami)
	let postsResult: { posts: PostData[]; nextCursor: CursorData | null };
	if (isLocked) {
		postsResult = { posts: [], nextCursor: null };
	} else {
		postsResult = await getProfilePosts(
			currentUser?.id ?? null,
			profileUser.id,
			settings.performanceSettings.postsPerGrid,
			null,
			sortMode,
			{ fallbackOrigin: url.origin }
		);
	}

	// 3. On récupère les favoris uniquement si c'est son propre profil
	let likedPostsResult: { posts: PostData[]; nextCursor: CursorData | null } = {
		posts: [],
		nextCursor: null
	};

	if (isOwnProfile && currentUser) {
		likedPostsResult = await getLikedPosts(
			currentUser.id,
			profileUser.id,
			settings.performanceSettings.postsPerGrid
		);
	}

	let pendingCount = 0;
	if (isOwnProfile) {
		pendingCount = await getPendingFollowCount(profileUser.id);
	}

	const storyBundle =
		isLocked || !currentUser ? null : await getUserStoryBundle(profileUser.id, currentUser.id);

	// Pour un visiteur non connecté sur un profil privé, ne rien exposer (ni avatar, ni nom, ni compteurs)
	const publicProfilePayload =
		isLocked && !currentUser
			? {
					id: '',
					username: profileUser.username,
					name: null,
					image: null,
					role: null,
					createdAt: profileUser.createdAt,
					genre: null,
					age: null,
					bio: null,
					contactEmail: null,
					site: null,
					profileVisibility: null,
					movedToHandle: null as string | null
				}
			: {
					...sanitizedProfile,
					id: profileUser.id,
					username: profileUser.username,
					name: profileUser.name,
					createdAt: profileUser.createdAt,
					genre: sanitizedProfile.genre ?? null,
					age: sanitizedProfile.age ?? null,
					bio: sanitizedProfile.bio ?? null,
					contactEmail: sanitizedProfile.contactEmail ?? null,
					site: sanitizedProfile.site ?? null,
					isRemote: Boolean(profileUser.isRemote),
					homeDomain: profileUser.homeDomain ?? null,
					movedToHandle: profileUser.movedToHandle ?? null
				};

	return {
		profile: publicProfilePayload,
		stats: {
			followers: isLocked ? 0 : profileUser.followersCount,
			following: isLocked ? 0 : profileUser.followingCount
		},
		isOwnProfile,
		isFollowing,
		isPending,
		isPrivateProfile,
		isLocked,
		lazy: {
			mutuals: getMutuals()
		},
		pendingCount,
		storyBundle,
		sessionUser: currentUser,
		posts: postsResult.posts,
		sortMode,
		likedPosts: likedPostsResult.posts,
		postsCursor: encodeCursor(postsResult.nextCursor),
		likesCursor: encodeCursor(likedPostsResult.nextCursor)
	};
};
