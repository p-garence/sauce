import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getUserById } from '#lib/server/users.ts';
import { DEFAULT_LOCALE } from '#lib/i18n/config.ts';
import { getServerAdminMessages } from '#lib/server/i18nContext.ts';
import { canAccessAdminConsole } from '#lib/permissions/roles.ts';
import type { User } from '#lib/types/index.ts';

export const load: LayoutServerLoad = async ({ parent, locals }) => {
	// 1. On récupère la session de base fournie par le layout racine
	const { session } = await parent();

	if (!session) {
		throw redirect(302, '/login');
	}

	// 2. On récupère notre utilisateur complet depuis le service users
	const dbUser = await getUserById(session.user.id);

	if (!dbUser) {
		throw redirect(302, '/login');
	}

	if (!canAccessAdminConsole(dbUser as User)) {
		throw redirect(302, '/flux');
	}

	const locale = locals.locale ?? DEFAULT_LOCALE;
	return {
		sessionUser: dbUser as User,
		i18nAdminMessages: getServerAdminMessages(locale)
	};
};
