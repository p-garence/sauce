import { requireSession } from '#lib/server/auth.ts';
import { fail, redirect } from '@sveltejs/kit';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { Actions, PageServerLoad } from './$types';
import {
	getUserFeeds,
	createUserFeed,
	updateUserFeed,
	deleteUserFeed,
	parseFeedFormData
} from '#lib/server/flux.ts';
import { getTrendingTags } from '#lib/server/tags.ts';
import {
	getUserById,
	ensureDefaultUserGroupsAndList,
	completeUserSetup
} from '#lib/server/users.ts';

export const load: PageServerLoad = async ({ request }) => {
	const session = await requireSession(request);

	const dbUser = await getUserById(session.user.id);
	if (!dbUser) {
		throw redirect(302, '/login');
	}

	if (dbUser.hasCompletedSetup) {
		throw redirect(302, '/flux');
	}

	const settings = await getInstanceSettings();
	const myGroups = await ensureDefaultUserGroupsAndList(session.user.id);

	const { feeds: myFeeds, activeFeedId } = await getUserFeeds(
		session.user.id,
		dbUser.activeFeedId as string | null
	);

	const trendingTags = await getTrendingTags(
		settings.performanceSettings.trendingTagsLimit,
		7,
		session.user.id
	);

	return {
		sessionUser: dbUser,
		feeds: myFeeds,
		groups: myGroups,
		trendingTags,
		activeFeedId
	};
};

export const actions: Actions = {
	createFeed: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const feedInput = parseFeedFormData(data);

		try {
			await createUserFeed(session.user.id, feedInput);
			return { success: true };
		} catch (err) {
			return fail(400, { feedError: (err as Error).message });
		}
	},

	updateFeed: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const feedId = data.get('feedId') as string;
		const feedInput = parseFeedFormData(data);

		try {
			await updateUserFeed(session.user.id, feedId, feedInput);
			return { success: true };
		} catch (err) {
			return fail(400, { feedError: (err as Error).message });
		}
	},

	deleteFeed: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const feedId = data.get('feedId') as string;

		try {
			await deleteUserFeed(session.user.id, feedId);
			return { success: true };
		} catch (err) {
			return fail(400, { feedError: (err as Error).message });
		}
	},

	completeSetup: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();

		const name = data.get('name')?.toString().trim() || session.user.name;

		if (name.length < 3) {
			return fail(400, { error: 'Le nom affiché doit contenir au moins 3 caractères.' });
		}

		const bio = data.get('bio')?.toString().trim() || null;

		const rawAvatarUrl = data.get('avatarUrl')?.toString().trim();
		if (
			rawAvatarUrl &&
			!rawAvatarUrl.startsWith('/media/') &&
			rawAvatarUrl !== session.user.image
		) {
			return fail(400, { error: "URL d'avatar invalide." });
		}
		const avatarUrl = rawAvatarUrl || session.user.image || null;

		const isPublicProfile = data.get('isPublicProfile') !== 'false';
		const requireFollowRequest = !isPublicProfile
			? true
			: data.get('requireFollowRequest') === 'true';
		const requireMessageApproval = data.get('requireMessageApproval') === 'true';
		const showFollowers = data.get('showFollowers') === 'true';
		const showFollowing = data.get('showFollowing') === 'true';

		try {
			const result = await completeUserSetup(session.user.id, {
				name,
				bio,
				avatarUrl,
				isPublicProfile,
				requireFollowRequest,
				requireMessageApproval,
				showFollowers,
				showFollowing
			});
			if (!result.ok) {
				return fail(result.status, { error: result.error });
			}
		} catch (error) {
			console.error('Erreur completeSetup:', error);
			return fail(500, { error: "Une erreur est survenue lors de l'enregistrement." });
		}

		return { success: true };
	}
};
