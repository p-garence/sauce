import { redirect } from '@sveltejs/kit';
import { getUserById } from '$lib/server/users';
import { getUserGroupsWithCounts } from '$lib/server/groups';
import { getIconSetById } from '$lib/server/icons';
import { getUserActiveEmojiData } from '$lib/server/emojis';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import type { LayoutServerLoad } from './$types';
import type { User, UserGroup } from '$lib/types';

export const load: LayoutServerLoad = async ({ parent, url }) => {
	// 1. On récupère la session de base fournie par le layout racine
	const { session } = await parent();

	if (!session) {
		const normalizedPath =
			url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
		const isPublicVisitorRoute =
			normalizedPath === '/public' ||
			normalizedPath.startsWith('/post/') ||
			/^\/profil\/[^/]+$/.test(normalizedPath) ||
			/^\/tag\/[^/]+$/.test(normalizedPath);

		if (isPublicVisitorRoute) {
			const instanceSettingsData = await getInstanceSettings();
			if (!instanceSettingsData.privacySettings.isPublicInstance) {
				throw redirect(302, '/login');
			}
			return {
				sessionUser: null as User | null,
				userGroups: [] as UserGroup[],
				instanceSettings: instanceSettingsData
			};
		}
		throw redirect(302, '/login');
	}

	// 2. On récupère notre utilisateur complet depuis le service users
	const dbUser = await getUserById(session.user.id);

	if (!dbUser) {
		throw redirect(302, '/login');
	}
	if (dbUser.isBanned) {
		throw redirect(302, '/banned');
	}

	const [myGroups, instanceSettingsData, activeEmojiData] = await Promise.all([
		getUserGroupsWithCounts(session.user.id),
		getInstanceSettings(),
		getUserActiveEmojiData(dbUser.id)
	]);

	let activeIconSet = null;
	if (dbUser.activeIconSetId) {
		activeIconSet = await getIconSetById(dbUser.activeIconSetId);
	} else if (
		instanceSettingsData.defaultIconPack === 'custom' &&
		instanceSettingsData.defaultIconSetId
	) {
		activeIconSet = await getIconSetById(instanceSettingsData.defaultIconSetId);
	}

	// 4. On le renvoie proprement typé.
	return {
		sessionUser: dbUser as User,
		userGroups: myGroups,
		instanceSettings: instanceSettingsData,
		activeIconSet,
		activeEmojiSet: activeEmojiData.activeSets[0] || null,
		activeEmojiSets: activeEmojiData.activeSets,
		activeEmojis: activeEmojiData.emojis,
		userFavoriteEmojis: activeEmojiData.favoriteEmojis
	};
};
