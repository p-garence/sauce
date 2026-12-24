import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { getMentionSuggestions } from '#lib/server/mentions.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const q = (url.searchParams.get('q') || '').trim().replace(/^@/, '');
	const chatId = url.searchParams.get('chatId');

	const users = await getMentionSuggestions(session.user.id, q, chatId);
	return json({ users });
};
