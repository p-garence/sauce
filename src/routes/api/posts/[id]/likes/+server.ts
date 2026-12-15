import { json } from '@sveltejs/kit';
import { requireApiSession } from '$lib/server/auth';
import { getPostLikers } from '$lib/server/posts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, url }) => {
	const session = await requireApiSession(request);

	const likes = await getPostLikers({
		viewerId: session.user.id,
		rawPostId: params.id,
		fallbackOrigin: url.origin
	});

	return json({ likes });
};
