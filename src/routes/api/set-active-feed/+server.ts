import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { setActiveUserFeed } from '#lib/server/flux.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	const { feedId } = (await request.json().catch(() => ({}))) as { feedId?: string };

	if (feedId && isValidUuid(feedId)) {
		const updated = await setActiveUserFeed(session.user.id, feedId);
		if (!updated) {
			return json({ error: 'Flux introuvable ou non autorisé' }, { status: 403 });
		}
	}

	return json({ success: true });
};
