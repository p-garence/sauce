import { json, error } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { getStoryInteractions } from '#lib/server/stories/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import { isAdminOrOwner } from '#lib/permissions/roles.ts';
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
		isAdminOrOwner(session.user.role)
	);

	return json(interactions);
};
