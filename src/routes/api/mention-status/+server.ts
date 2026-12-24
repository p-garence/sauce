import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { getMentionStatuses } from '#lib/server/mentions.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	await requireApiSession(request);

	const rawUsernames = url.searchParams.get('usernames') || '';
	const usernames = rawUsernames
		.split(',')
		.map((u) => u.trim().toLowerCase().replace(/^@/, ''))
		.filter((u) => u.length > 0)
		.slice(0, 50);

	const statuses = await getMentionStatuses(usernames);
	return json({ statuses });
};
