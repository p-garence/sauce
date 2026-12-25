import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getPublicChronologicalPosts } from '#lib/server/posts/index.ts';
import { encodeCursor } from '#lib/server/cursor.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { sessionUser } = await parent();
	const settings = await getInstanceSettings();

	if (!settings.privacySettings.isPublicInstance) {
		throw redirect(302, sessionUser ? '/flux' : '/login');
	}

	const result = await getPublicChronologicalPosts(settings.performanceSettings.postsPerScroll);

	return {
		posts: result.posts,
		initialCursor: encodeCursor(result.nextCursor),
		instanceName: settings.generalSettings.instanceName,
		instanceDescription: settings.generalSettings.instanceDescription,
		isLoggedIn: Boolean(sessionUser)
	};
};
