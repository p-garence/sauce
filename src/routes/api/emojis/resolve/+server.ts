import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveCustomEmojis } from '#lib/server/emojiPreferences.ts';

export const GET: RequestHandler = async ({ url, locals }) => {
	const namesParam = url.searchParams.get('names') || '';
	const requestedKeys = Array.from(
		new Set(
			namesParam
				.split(',')
				.map((n) =>
					n
						.trim()
						.toLowerCase()
						.replace(/[^a-z0-9_-]/g, '')
				)
				.filter(Boolean)
		)
	).slice(0, 50);

	const result = await resolveCustomEmojis(requestedKeys, locals.user?.id ?? null);
	return json(result);
};
