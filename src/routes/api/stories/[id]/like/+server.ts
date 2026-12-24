import { json, isHttpError } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { toggleStoryLike } from '#lib/server/stories/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const storyId = params.id;

	if (!storyId || !isValidUuid(storyId)) {
		return json({ success: false, message: 'Story introuvable' }, { status: 404 });
	}

	let action: 'like' | 'unlike' | undefined;
	try {
		const body = await request.json();
		if (body?.action === 'like' || body?.action === 'unlike') {
			action = body.action;
		}
	} catch {
		// Body optionnel si on fait un toggle simple
	}

	try {
		const result = await toggleStoryLike(storyId, session.user.id, action);
		return json(result);
	} catch (err: unknown) {
		if (isHttpError(err)) throw err;
		console.error('Erreur POST /api/stories/[id]/like:', err);
		const message = err instanceof Error ? err.message : 'Erreur interne';
		return json({ success: false, message }, { status: 500 });
	}
};
