/**
 * @module routes/admin/stories/+page.server
 * @description Contrôleur serveur pour la modération des stories.
 */

import { fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import {
	assertAdmin,
	getAdminStories,
	getAdminStats,
	deleteStoryByAdmin,
	archiveStoryByAdmin
} from '#lib/server/admin.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { encodeCursor } from '#lib/server/cursor.ts';

function getErrorMessage(err: unknown): string {
	return err instanceof Error ? err.message : 'Une erreur est survenue';
}

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);
	const settings = await getInstanceSettings();

	const [storiesData, stats] = await Promise.all([
		getAdminStories({
			limit: settings.performanceSettings.adminItemsPerPage,
			adminUserId: locals.user?.id
		}),
		getAdminStats()
	]);

	return {
		stories: storiesData.stories,
		storiesCursor: encodeCursor(storiesData.nextCursor),
		totalStories: stats.totalStories
	};
};

export const actions: Actions = {
	deleteStory: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const storyId = form.get('storyId') as string;
		try {
			await deleteStoryByAdmin(locals.user!.id, storyId);
			return { success: true };
		} catch (err) {
			return fail(400, { message: getErrorMessage(err) });
		}
	},

	archiveStory: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const storyId = form.get('storyId') as string;
		try {
			await archiveStoryByAdmin(locals.user!.id, storyId);
			return { success: true };
		} catch (err) {
			return fail(400, { message: getErrorMessage(err) });
		}
	}
};
