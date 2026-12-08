import { error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { user as userTable } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { getLikedPosts, getProfilePosts } from '$lib/server/posts';
import {
	checkFollowStatus,
	getMutualFollowsCount,
	getPendingFollowCount
} from '$lib/server/follows';
import { encodeCursor } from '$lib/server/cursor';
import { getUserStoryBundle } from '$lib/server/stories';
import {
	isBlockedBidirectional,
	isUserProfilePublic,
	sanitizeUserForViewer
} from '$lib/server/permissions';
import { ensureSystemUser } from '$lib/server/admin';
import type { PageServerLoad } from './$types';
import type { PostData } from '$lib/types';
import type { CursorData } from '$lib/server/cursor';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { fetchRemoteInstanceFeed, mapFederatedPostToPostData } from '$lib/server/federation';
import type { PostSortMode } from '$lib/types';

export const load: PageServerLoad = async ({ params, url, parent }) => {
	// 1. On récupère la session depuis le layout (peut être null pour un visiteur anonyme)
	const { sessionUser } = await parent();
	const currentUser = sessionUser ?? null;
	const targetUsername = params.username;
	const sortMode = (url.searchParams.get('sort') as PostSortMode) || 'chrono';

	if (targetUsername === 'serveur') {
		await ensureSystemUser();
	}

	const profileUser = await db.query.user.findFirst({
		where: eq(userTable.username, targetUsername)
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

	// 2. On récupère les publications classiques (ou distantes si profil fédéré)
	let postsResult: { posts: PostData[]; nextCursor: CursorData | null };
	if (isLocked) {
		postsResult = { posts: [], nextCursor: null };
	} else if (profileUser.isRemote && profileUser.homeDomain && profileUser.username) {
		const localAuthorUsername = profileUser.username.split('@')[0];
		const remoteItems = await fetchRemoteInstanceFeed({
			domain: profileUser.homeDomain,
			limit: settings.performanceSettings.postsPerGrid,
			authorUsername: localAuthorUsername,
			fallbackOrigin: url.origin
		}).catch(() => []);
		postsResult = {
			posts: remoteItems.map(mapFederatedPostToPostData),
			nextCursor: null
		};
	} else {
		postsResult = await getProfilePosts(
			currentUser?.id ?? null,
			profileUser.id,
			settings.performanceSettings.postsPerGrid,
			null,
			sortMode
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
					profileVisibility: null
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
					homeDomain: profileUser.homeDomain ?? null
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
