import { json, isHttpError } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { togglePostHide } from '#lib/server/posts/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	const body = (await request.json().catch(() => ({}))) as {
		postId?: unknown;
		action?: unknown;
	};
	const rawPostId = typeof body?.postId === 'string' ? body.postId : '';
	const action = body?.action === 'hide' || body?.action === 'unhide' ? body.action : null;

	if (!rawPostId || !action) {
		return json({ error: 'Requête invalide' }, { status: 400 });
	}

	try {
		const res = await togglePostHide({
			userId: session.user.id,
			rawPostId,
			action,
			fallbackOrigin: url.origin
		});

		if (!res.ok) {
			return json({ error: res.error }, { status: res.status });
		}

		return json({
			success: true,
			...(res.materializedPostId ? { materializedPostId: res.materializedPostId } : {})
		});
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error('Erreur toggle hide post:', err);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
