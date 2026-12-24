import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { manageFollowRequest } from '#lib/server/follows.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	const { followerId, action } = (await request.json().catch(() => ({}))) as {
		followerId?: string;
		action?: 'accept' | 'refuse';
	};
	const currentUserId = session.user.id;

	if (!followerId || !action || !['accept', 'refuse'].includes(action)) {
		return json({ error: 'Requête invalide' }, { status: 400 });
	}

	try {
		const result = await manageFollowRequest(currentUserId, followerId, action);
		return json(result);
	} catch (error) {
		console.error('Erreur manage follow:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};
