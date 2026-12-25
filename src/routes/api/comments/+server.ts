import { json, isHttpError } from '@sveltejs/kit';
import { requireApiSession, getOptionalSession } from '#lib/server/auth.ts';
import { getComments, createComment } from '#lib/server/comments.ts';
import {
	isEphemeralFederatedPostId,
	resolveLocalOrFederatedPostId
} from '#lib/server/federation/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { clampLimit } from '#lib/constants.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await getOptionalSession(request);
	const settings = await getInstanceSettings();

	if (!session && !settings.privacySettings.isPublicInstance) {
		return json({ error: 'Authentification requise' }, { status: 401 });
	}

	const rawPostId = url.searchParams.get('postId') || '';
	if (!rawPostId) return json({ error: 'Post ID manquant' }, { status: 400 });

	if (isEphemeralFederatedPostId(rawPostId) && !session?.user?.id) {
		return json([]);
	}

	const resolved = await resolveLocalOrFederatedPostId(rawPostId, { fallbackOrigin: url.origin });
	if (!resolved) return json([]);
	const { postId } = resolved;

	const parentId = url.searchParams.get('parentId');
	const sort = url.searchParams.get('sort') || 'newest';
	const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
	const limit = clampLimit(
		url.searchParams.get('limit'),
		settings.performanceSettings.commentsPerLoad,
		settings.performanceSettings.maxCommentsPerRequest
	);

	try {
		const fetchedComments = await getComments({
			postId,
			viewerId: session?.user?.id ?? null,
			parentId,
			sort,
			page,
			limit
		});
		return json(fetchedComments);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error('Erreur fetch comments:', err);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const body = (await request.json().catch(() => null)) as {
		postId?: unknown;
		content?: unknown;
		parentId?: string | null;
	} | null;
	const rawPostId = typeof body?.postId === 'string' ? body.postId : '';
	const content = body?.content;
	const parentId = body?.parentId;

	if (!rawPostId || typeof content !== 'string' || content.trim() === '') {
		return json({ error: 'Données invalides' }, { status: 400 });
	}

	const settings = await getInstanceSettings();
	if (content.trim().length > settings.performanceSettings.maxCommentLength) {
		return json(
			{
				error: `Le commentaire ne peut pas dépasser ${settings.performanceSettings.maxCommentLength} caractères.`
			},
			{ status: 400 }
		);
	}

	try {
		const resolved = await resolveLocalOrFederatedPostId(rawPostId, { fallbackOrigin: url.origin });
		if (!resolved) {
			return json({ error: 'Publication distante introuvable' }, { status: 404 });
		}

		const newComment = await createComment({
			postId: resolved.postId,
			authorId: session.user.id,
			content,
			parentId
		});
		return json(newComment);
	} catch (err) {
		if (isHttpError(err)) throw err;
		console.error('Erreur post comment:', err);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
