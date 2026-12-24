import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { updateSinglePostVisibility } from '#lib/server/posts/index.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const postId = params.id;

	if (!postId) return json({ error: 'ID du post manquant' }, { status: 400 });

	try {
		const body = (await request.json().catch(() => ({}))) as {
			visibility?: unknown;
			groupId?: unknown;
		};
		const visibility = typeof body?.visibility === 'string' ? body.visibility : '';
		const groupId = typeof body?.groupId === 'string' ? body.groupId : null;

		const res = await updateSinglePostVisibility({
			postId,
			authorId: session.user.id,
			visibility,
			groupId
		});

		if (!res.ok) {
			return json({ error: res.error }, { status: res.status });
		}

		return json({ success: true, visibility: res.visibility });
	} catch (error) {
		console.error('Erreur MAJ visibilité:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};
