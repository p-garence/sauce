import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getUserById } from '#lib/server/users.ts';
import type { User } from '#lib/types/index.ts';

export const load: LayoutServerLoad = async ({ parent }) => {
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

	if ((dbUser as User).role !== 'admin') {
		throw redirect(302, '/flux');
	}

	return { sessionUser: dbUser as User };
};
