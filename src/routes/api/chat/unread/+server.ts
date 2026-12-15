import { requireApiSession } from '$lib/server/auth';
import { getUnreadAndMutedChats } from '$lib/server/chat';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	const result = await getUnreadAndMutedChats(session.user.id);
	return json(result);
};
