import { redirect, fail } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import { getBlockedUsersList, unblockUserGlobal } from '#lib/server/permissions/index.ts';
import {
	getUserFeeds,
	createUserFeed,
	updateUserFeed,
	deleteUserFeed,
	parseFeedFormData,
	sanitizeRecoParams,
	setActiveUserFeed
} from '#lib/server/flux.ts';
import { listActiveStoreAlgorithms } from '#lib/server/reco/index.ts';
import { createUserGroup, updateUserGroup, deleteUserGroup } from '#lib/server/groups.ts';
import {
	bulkUpdateVisibility,
	makePostsConnections,
	makePostsPrivate
} from '#lib/server/posts/index.ts';
import { getUserMediaUsage } from '#lib/server/media/index.ts';
import { getTrendingTags } from '#lib/server/tags.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import {
	countRevokedExternalComments,
	getMemberInstanceOverview
} from '#lib/server/federation/index.ts';
import {
	generateUserInviteKey,
	getUserInviteKeys,
	restoreUserExternalComments,
	updateUserAccountInfo,
	updateUserBehaviorToggles,
	updateUserConsentLevel,
	updateUserEmail,
	updateUserLocale,
	updateUserNotificationToggles,
	updateUserPrivacyToggles,
	updateUserTheme,
	updateUserThemeColors,
	updateUserUsername
} from '#lib/server/accountSettings.ts';
import { LOCALE_COOKIE_NAME } from '#lib/i18n/config.ts';
import type { ConsentLevel, PostVisibility } from '#lib/types/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { sessionUser, userGroups } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const myKeys = await getUserInviteKeys(sessionUser.id);

	const { feeds: myFeeds } = await getUserFeeds(
		sessionUser.id,
		sessionUser.activeFeedId as string | null
	);

	const settings = await getInstanceSettings();
	const mediaUsage = await getUserMediaUsage(sessionUser.id);
	const trendingTags = await getTrendingTags(
		settings.performanceSettings.trendingTagsLimit,
		7,
		sessionUser.id
	);
	const [blockedUsers, instanceOverview, storeAlgorithms, revokedExternalCommentsCount] =
		await Promise.all([
			getBlockedUsersList(sessionUser.id),
			getMemberInstanceOverview(url.origin),
			listActiveStoreAlgorithms(),
			countRevokedExternalComments(sessionUser.id)
		]);

	return {
		user: sessionUser,
		keys: myKeys,
		feeds: myFeeds,
		userGroups,
		mediaUsage,
		trendingTags,
		blockedUsers,
		instanceOverview,
		storeAlgorithms,
		revokedExternalCommentsCount
	};
};

export const actions: Actions = {
	updateUsername: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserUsername(session.user.id, data.get('username')?.toString());
		if (!res.ok) return fail(res.status, { usernameError: res.message });
		return { usernameSuccess: true, usernameMessage: res.message };
	},

	updateEmail: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserEmail(session.user.id, data.get('email')?.toString());
		if (!res.ok) return fail(res.status, { emailError: res.message });
		return { emailSuccess: true, emailMessage: res.message };
	},

	updateAccountInfo: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserAccountInfo(
			session.user.id,
			data.get('username')?.toString(),
			data.get('email')?.toString()
		);
		if (!res.ok) return fail(res.status, { accountError: res.message });
		return { accountSuccess: true, accountMessage: res.message };
	},

	generateKey: async ({ request }) => {
		const session = await requireSession(request);
		const res = await generateUserInviteKey(session.user.id);
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true };
	},

	unblockUser: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const targetUserId = data.get('targetUserId')?.toString();

		if (!targetUserId) {
			return fail(400, { success: false, message: 'Utilisateur invalide.' });
		}

		try {
			await unblockUserGlobal(session.user.id, targetUserId);
			return { success: true, message: 'Utilisateur débloqué avec succès.' };
		} catch (e) {
			console.error('Erreur unblockUser:', e);
			return fail(500, { success: false, message: 'Impossible de débloquer cet utilisateur.' });
		}
	},

	createFeed: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const feedInput = parseFeedFormData(data);

		try {
			await createUserFeed(session.user.id, feedInput);
			return { success: true };
		} catch (err) {
			return fail(400, { message: (err as Error).message });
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
			return fail(400, { message: (err as Error).message });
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
			return fail(400, { message: (err as Error).message });
		}
	},

	updateConsentLevel: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const rawLevel = String(data.get('consentLevel') ?? '').trim() as ConsentLevel;
		const res = await updateUserConsentLevel(session.user.id, rawLevel);
		if (!res.ok) {
			return fail(res.status, { consentSuccess: false, consentMessage: res.message });
		}
		const label =
			rawLevel === 'total'
				? 'Contribution collaborative anonymisée activée.'
				: rawLevel === 'partial'
					? 'Affinité locale & éphémère activée (aucune donnée stockée sur le moteur).'
					: 'Personnalisation désactivée (stories chronologiques et signaux externes purgés).';
		return { consentSuccess: true, consentMessage: label };
	},

	installAlgoFeed: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const name = String(data.get('name') ?? '').trim();
		const recoServerId = String(data.get('recoServerId') ?? '').trim() || null;
		const recoAlgoId = String(data.get('recoAlgoId') ?? '').trim();
		const recoParams = sanitizeRecoParams(data.get('recoParams'));
		const activateNow = data.get('activateNow') === 'true' || data.get('activateNow') === 'on';

		try {
			const created = await createUserFeed(session.user.id, {
				name: name || 'Pour Toi',
				source: 'recommended',
				recoServerId,
				recoAlgoId,
				recoParams,
				hideSeen: true,
				showStories: true
			});

			if (activateNow && created?.id) {
				await setActiveUserFeed(session.user.id, created.id);
			}

			return {
				algoSuccess: true,
				algoMessage: activateNow
					? `Le flux "${created.name}" a été ajouté et défini comme flux actif.`
					: `Le flux "${created.name}" a été ajouté à vos flux.`
			};
		} catch (err) {
			return fail(400, {
				algoSuccess: false,
				algoMessage: (err as Error).message || "Impossible d'ajouter ce flux."
			});
		}
	},

	updateBehaviorToggles: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserBehaviorToggles(session.user.id, data.get('doubleTap') === 'true');
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true };
	},

	updateTheme: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserTheme(session.user.id, data.get('theme')?.toString());
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true, theme: res.theme };
	},

	updateThemeColors: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserThemeColors(session.user.id, {
			accent: data.get('accent')?.toString() ?? null,
			bg: data.get('bg')?.toString() ?? null
		});
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true, themeColors: res.themeColors };
	},

	updateLocale: async ({ request, cookies }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserLocale(session.user.id, data.get('locale')?.toString() ?? null);
		if (!res.ok) return fail(res.status, { message: res.message });

		if (res.locale) {
			cookies.set(LOCALE_COOKIE_NAME, res.locale, {
				path: '/',
				httpOnly: false,
				sameSite: 'lax',
				maxAge: 60 * 60 * 24 * 365
			});
		} else {
			cookies.delete(LOCALE_COOKIE_NAME, { path: '/' });
		}
		return { success: true, locale: res.locale };
	},

	updatePrivacyToggles: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserPrivacyToggles(session.user.id, {
			isPublicProfile: data.get('isPublicProfile') !== 'false',
			requireFollowRequest: data.get('requireFollowRequest') === 'true',
			requireMessageApproval: data.get('requireMessageApproval') === 'true',
			showFollowers: data.get('showFollowers') === 'true',
			showFollowing: data.get('showFollowing') === 'true',
			allowMentions: data.get('allowMentions') === 'true'
		});
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true };
	},

	restoreExternalComments: async ({ request }) => {
		const session = await requireSession(request);
		const res = await restoreUserExternalComments(session.user.id);
		if (!res.ok) return fail(res.status, { success: false, message: res.message });
		return {
			success: true,
			message:
				res.count > 0
					? `${res.count} commentaire(s) remis en file de republication vers leurs instances d'origine.`
					: 'Aucun commentaire externe à restaurer.'
		};
	},

	bulkUpdateVisibility: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();

		const rawVisibility = data.get('visibility') as string;
		let visibility: PostVisibility;
		let groupId: string | null = null;

		if (rawVisibility?.startsWith('group:')) {
			visibility = 'group';
			groupId = rawVisibility.split(':')[1] || null;
		} else if (['public', 'network', 'followers', 'private'].includes(rawVisibility)) {
			visibility = rawVisibility as PostVisibility;
		} else {
			return fail(400, { success: false, message: 'Option de visibilité invalide.' });
		}

		const updatePosts = data.get('updatePosts') !== 'false';
		const updateStories = data.get('updateStories') !== 'false';

		try {
			await bulkUpdateVisibility(session.user.id, {
				visibility,
				groupId,
				updatePosts,
				updateStories
			});

			return {
				success: true,
				message:
					'La visibilité de vos anciennes publications et stories a été mise à jour avec succès.'
			};
		} catch (error) {
			console.error('Erreur bulkUpdateVisibility:', error);
			return fail(400, {
				success: false,
				message: (error as Error).message || 'Impossible de modifier la visibilité de vos contenus.'
			});
		}
	},

	makePostsConnections: async ({ request }) => {
		const session = await requireSession(request);

		try {
			await makePostsConnections(session.user.id);
			return {
				success: true,
				message: 'Vos publications publiques sont désormais réservées à vos connexions.'
			};
		} catch (error) {
			console.error('Erreur makePostsConnections:', error);
			return fail(500, {
				success: false,
				message: 'Impossible de modifier la visibilité de vos posts.'
			});
		}
	},

	makePostsPrivate: async ({ request }) => {
		const session = await requireSession(request);

		try {
			await makePostsPrivate(session.user.id);
			return { success: true, message: 'Toutes vos publications sont désormais privées.' };
		} catch (error) {
			console.error('Erreur makePostsPrivate:', error);
			return fail(500, {
				success: false,
				message: 'Impossible de modifier la visibilité de vos posts.'
			});
		}
	},

	updateNotificationToggles: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const res = await updateUserNotificationToggles(session.user.id, {
			all: data.get('all') === 'true',
			follow: data.get('follow') === 'true',
			message: data.get('message') === 'true',
			like: data.get('like') === 'true',
			comment: data.get('comment') === 'true'
		});
		if (!res.ok) return fail(res.status, { message: res.message });
		return { success: true };
	},

	createGroup: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const name = data.get('name')?.toString() || '';
		const color = data.get('color')?.toString() || '#10b981';
		const icon = data.get('icon')?.toString() || null;

		try {
			await createUserGroup({ ownerId: session.user.id, name, color, icon });
			return { success: true };
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},

	updateGroup: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const groupId = data.get('groupId')?.toString() || '';
		const name = data.get('name')?.toString() || '';
		const color = data.get('color')?.toString() || '#10b981';
		const icon = data.get('icon')?.toString() || null;

		try {
			await updateUserGroup({ groupId, ownerId: session.user.id, name, color, icon });
			return { success: true };
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},

	deleteGroup: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const groupId = data.get('groupId')?.toString() || '';

		try {
			await deleteUserGroup(groupId, session.user.id);
			return { success: true };
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	}
};
