// src/routes/+layout.server.ts
import { redirect } from '@sveltejs/kit';
import { SYSTEM_USER_ID } from '#lib/server/admin.ts';
import { hasAnyRegisteredUser } from '#lib/server/users.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { DEFAULT_LOCALE } from '#lib/i18n/config.ts';
import { getServerAppMessages } from '#lib/server/i18nContext.ts';
import type { LayoutServerLoad } from './$types';

let hasRegisteredUser = false;

export const load: LayoutServerLoad = async ({ locals, url }) => {
	// 1. Vérification rapide de l'existence d'au moins 1 utilisateur réel (hors compte système interne)
	if (!hasRegisteredUser) {
		if (await hasAnyRegisteredUser(SYSTEM_USER_ID)) {
			hasRegisteredUser = true;
		}
	}

	// Si 0 utilisateur, on verrouille tout et on redirige vers l'installation
	if (!hasRegisteredUser && url.pathname !== '/admin-setup') {
		throw redirect(302, '/admin-setup');
	}

	// Si l'admin existe déjà, on interdit de retourner sur l'installation
	if (hasRegisteredUser && url.pathname === '/admin-setup') {
		throw redirect(302, locals.user ? '/flux' : '/login');
	}

	// 2. Gestion de la session depuis locals (déjà résolue et vérifiée dans hooks.server.ts)
	const sessionUser = locals.user;
	const rawSession = locals.session;

	if (sessionUser?.isBanned && url.pathname !== '/banned') {
		throw redirect(302, '/banned');
	}

	if (sessionUser && !sessionUser.hasCompletedSetup && url.pathname !== '/setup') {
		throw redirect(302, '/setup');
	}
	if (sessionUser && sessionUser.hasCompletedSetup && url.pathname === '/setup') {
		throw redirect(302, '/flux');
	}
	if (sessionUser && sessionUser.hasCompletedSetup && url.pathname === '/') {
		throw redirect(302, '/flux');
	}

	const instanceSettingsData = await getInstanceSettings();
	const isPrivateInstance = !instanceSettingsData.privacySettings.isPublicInstance;

	if (!sessionUser) {
		const normalizedPath =
			url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

		if (isPrivateInstance) {
			const allowedPrivateRoutes = [
				'/login',
				'/admin-setup',
				'/reinitialiser-mot-de-passe',
				'/regles'
			];
			if (!allowedPrivateRoutes.includes(normalizedPath)) {
				throw redirect(302, '/login');
			}
		} else {
			const publicRoutes = [
				'/login',
				'/admin-setup',
				'/reinitialiser-mot-de-passe',
				'/public',
				'/regles'
			];
			const isPublicPostRoute = normalizedPath.startsWith('/post/');
			const isPublicProfileRoute = /^\/profil\/[^/]+$/.test(normalizedPath);
			const isPublicTagRoute = /^\/tag\/[^/]+$/.test(normalizedPath);
			if (
				!isPublicPostRoute &&
				!isPublicProfileRoute &&
				!isPublicTagRoute &&
				!publicRoutes.includes(normalizedPath)
			) {
				throw redirect(302, '/login');
			}
		}
	}

	const session =
		sessionUser && rawSession
			? {
					user: sessionUser,
					session: {
						id: rawSession.id,
						userId: rawSession.userId,
						expiresAt: rawSession.expiresAt
					}
				}
			: null;

	const locale = locals.locale ?? DEFAULT_LOCALE;
	const i18nMessages = getServerAppMessages(locale);
	const i18nFallbackMessages =
		locale !== DEFAULT_LOCALE ? getServerAppMessages(DEFAULT_LOCALE) : undefined;

	return {
		session,
		instanceSettings: instanceSettingsData,
		locale,
		i18nMessages,
		i18nFallbackMessages
	};
};
