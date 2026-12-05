import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}
	if (!locals.user.isBanned) {
		throw redirect(302, locals.user.hasCompletedSetup ? '/flux' : '/setup');
	}
	return {};
};
