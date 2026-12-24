import { json, isHttpError } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { recordStoryView } from '#lib/server/stories/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const storyId = params.id;

	if (!storyId || !isValidUuid(storyId)) {
		return json({ success: false, message: 'Story introuvable' }, { status: 404 });
	}

	try {
		const isNew = await recordStoryView(storyId, session.user.id);
		return json({ success: true, isNew });
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error('Erreur POST /api/stories/[id]/view:', err);
		return json({ success: false }, { status: 500 });
	}
};
