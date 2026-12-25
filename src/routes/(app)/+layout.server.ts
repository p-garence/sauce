import { redirect } from '@sveltejs/kit';
import { getUserById } from '#lib/server/users.ts';
import { getUserGroupsWithCounts } from '#lib/server/groups.ts';
import { getActivePacksForUser } from '#lib/server/assetPacks/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { EmojiPackPayload, IconPackPayload } from '#lib/assets/types.ts';
import type { LayoutServerLoad } from './$types';
import type { EmojiItem, EmojiSet, IconSet, User, UserGroup } from '#lib/types/index.ts';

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

	const [myGroups, instanceSettingsData, unifiedIconPacks, unifiedEmojiPacks] = await Promise.all([
		getUserGroupsWithCounts(session.user.id),
		getInstanceSettings(),
		getActivePacksForUser(dbUser.id, 'icon').catch(() => []),
		getActivePacksForUser(dbUser.id, 'emoji').catch(() => [])
	]);

	let activeIconSet: IconSet | null = null;
	if (unifiedIconPacks.length > 0) {
		const p = unifiedIconPacks[0];
		const payload = p.payload as IconPackPayload | undefined;
		activeIconSet = {
			id: p.id,
			ownerId: p.ownerId,
			owner: p.owner ?? undefined,
			name: p.name,
			description: p.description,
			icons: payload?.icons || {},
			fallback: payload?.fallback || 'lucide',
			isPublished: p.isPublished,
			isDeletedByOwner: p.isDeletedByOwner,
			isInstanceDefault: p.isInstanceDefault,
			createdAt: new Date(p.createdAt),
			updatedAt: new Date(p.updatedAt)
		};
	}

	const activeEmojiSets: EmojiSet[] = unifiedEmojiPacks.map((p) => {
		const payload = p.payload as EmojiPackPayload | undefined;
		return {
			id: p.id,
			ownerId: p.ownerId,
			owner: p.owner ?? undefined,
			name: p.name,
			description: p.description,
			emojis: Array.isArray(payload?.emojis) ? payload.emojis : [],
			favoriteEmojiIds: [],
			isPublished: p.isPublished,
			isDeletedByOwner: p.isDeletedByOwner,
			isInstanceDefault: p.isInstanceDefault,
			createdAt: new Date(p.createdAt),
			updatedAt: new Date(p.updatedAt)
		};
	});

	const emojisById = new Map<string, EmojiItem>();
	for (const s of activeEmojiSets) {
		for (const em of s.emojis) {
			if (em.id && !emojisById.has(em.id)) {
				emojisById.set(em.id, em);
			}
		}
	}
	const activeEmojis = Array.from(emojisById.values());

	const favIds = Array.isArray(dbUser.favoriteEmojiIds)
		? (dbUser.favoriteEmojiIds as string[])
		: [];
	const userFavoriteEmojis = favIds
		.map((id) => emojisById.get(id))
		.filter((em): em is EmojiItem => Boolean(em));

	return {
		sessionUser: dbUser as User,
		userGroups: myGroups,
		instanceSettings: instanceSettingsData,
		activeIconSet,
		activeEmojiSet: activeEmojiSets[0] || null,
		activeEmojiSets,
		activeEmojis,
		userFavoriteEmojis
	};
};
