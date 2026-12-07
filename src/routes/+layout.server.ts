// src/routes/+layout.server.ts
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { ne } from 'drizzle-orm';
import { redirect } from '@sveltejs/kit';
import { SYSTEM_USER_ID } from '$lib/server/admin';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import type { LayoutServerLoad } from './$types';

let hasRegisteredUser = false;

export const load: LayoutServerLoad = async ({ locals, url }) => {
	// 1. Vérification rapide de l'existence d'au moins 1 utilisateur réel (hors compte système interne)
	if (!hasRegisteredUser) {
		const [existingUser] = await db
			.select({ id: user.id })
			.from(user)
			.where(ne(user.id, SYSTEM_USER_ID))
			.limit(1);
		if (existingUser) {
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
			const allowedPrivateRoutes = ['/login', '/admin-setup', '/reinitialiser-mot-de-passe'];
			if (!allowedPrivateRoutes.includes(normalizedPath)) {
				throw redirect(302, '/login');
			}
		} else {
			const publicRoutes = ['/login', '/admin-setup', '/reinitialiser-mot-de-passe', '/public'];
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

	return { session, instanceSettings: instanceSettingsData };
};
