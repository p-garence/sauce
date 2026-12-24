import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { recordPostViews } from '#lib/server/posts/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json().catch(() => ({}))) as { postIds?: unknown };
		const postIds = Array.isArray(body?.postIds)
			? body.postIds.filter((id): id is string => typeof id === 'string')
			: [];

		if (postIds.length === 0) {
			return json({ success: true });
		}

		await recordPostViews(session.user.id, postIds);

		return json({ success: true });
	} catch (error: unknown) {
		const errObj = error as { code?: string; cause?: { code?: string } } | null;
		const code = errObj?.code || errObj?.cause?.code;
		if (code === '23503') {
			return json({ success: true, note: 'Post introuvable (déjà supprimé)' });
		}

		console.error('Erreur mark as seen:', error);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
