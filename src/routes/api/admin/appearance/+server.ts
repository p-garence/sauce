import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertAdmin } from '$lib/server/admin';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { getPublishedIconSets } from '$lib/server/icons';
import { getPublishedEmojiSets } from '$lib/server/emojis';

export const GET: RequestHandler = async ({ locals }) => {
	assertAdmin(locals.user);

	const [settings, publishedIconSets, publishedEmojiSets] = await Promise.all([
		getInstanceSettings(),
		getPublishedIconSets(),
		getPublishedEmojiSets()
	]);

	return json({
		settings,
		publishedIconSets,
		publishedEmojiSets
	});
};
