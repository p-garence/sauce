import { json } from '@sveltejs/kit';
import { requireApiSession, getOptionalSession } from '#lib/server/auth.ts';
import { getPostById, deletePostById } from '#lib/server/posts/index.ts';
import { isAdminOrOwner } from '#lib/permissions/roles.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
	const session = await getOptionalSession(request);
	const postId = params.id;

	if (!postId) return json({ error: 'ID du post manquant' }, { status: 400 });

	try {
		const post = await getPostById(postId, session?.user?.id ?? null);
		if (!post) {
			return json({ error: 'Post introuvable ou non autorisé' }, { status: 404 });
		}
		return json({ post });
	} catch (error) {
		console.error('Erreur get post by id:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const postId = params.id;

	if (!postId) return json({ error: 'ID du post manquant' }, { status: 400 });

	try {
		const res = await deletePostById({
			postId,
			actorId: session.user.id,
			isAdmin: isAdminOrOwner(session.user.role)
		});

		if (!res.ok) {
			return json({ error: res.error }, { status: res.status });
		}

		return json({ success: true });
	} catch (error) {
		console.error('Erreur lors de la suppression du post:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};
