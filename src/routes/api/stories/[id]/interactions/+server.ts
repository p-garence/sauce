import { json, error } from '@sveltejs/kit';
import { requireApiSession } from '$lib/server/auth';
import { getStoryInteractions } from '$lib/server/stories';
import { isValidUuid } from '$lib/utils/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const storyId = params.id;

	if (!isValidUuid(storyId)) {
		throw error(404, 'Story introuvable');
	}

	const interactions = await getStoryInteractions(
		storyId,
		session.user.id,
		session.user.role === 'admin'
	);

	return json(interactions);
};
