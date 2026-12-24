import { json, isHttpError } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { replyToStory } from '#lib/server/stories/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const storyId = params.id;

	if (!storyId || !isValidUuid(storyId)) {
		return json({ success: false, message: 'Story introuvable' }, { status: 404 });
	}

	try {
		const { message } = (await request.json().catch(() => ({}))) as { message?: unknown };
		if (!message || typeof message !== 'string' || !message.trim()) {
			return json({ success: false, message: 'Message requis' }, { status: 400 });
		}

		const result = await replyToStory(storyId, session.user.id, message);
		return json(result);
	} catch (err: unknown) {
		if (isHttpError(err)) throw err;
		console.error('Erreur POST /api/stories/[id]/reply:', err);
		const message = err instanceof Error ? err.message : 'Erreur interne';
		return json({ success: false, message }, { status: 500 });
	}
};
