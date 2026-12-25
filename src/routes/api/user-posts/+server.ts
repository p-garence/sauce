import { json } from '@sveltejs/kit';
import { getOptionalSession } from '#lib/server/auth.ts';
import { getProfilePosts, getLikedPosts } from '#lib/server/posts/index.ts';
import { getUserByUsername } from '#lib/server/users.ts';
import { decodeCursor, encodeCursor } from '#lib/server/cursor.ts';
import type { RequestHandler } from './$types';
import type { PostSortMode } from '#lib/types/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { clampLimit } from '#lib/constants.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await getOptionalSession(request);
	const settings = await getInstanceSettings();

	if (!session && !settings.privacySettings.isPublicInstance) {
		return json({ error: 'Authentification requise' }, { status: 401 });
	}

	const viewerId = session?.user?.id ?? null;

	let authorId = url.searchParams.get('authorId');
	const username = url.searchParams.get('username'); // PostGrid utilise parfois username
	const type = url.searchParams.get('type') || 'posts';
	const sort = (url.searchParams.get('sort') as PostSortMode) || 'chrono';
	const numberOfPost = clampLimit(
		url.searchParams.get('numberOfPost'),
		settings.performanceSettings.postsPerGrid,
		settings.performanceSettings.maxPostsPerRequest
	);

	// Décodage du curseur
	const cursorStr = url.searchParams.get('cursor');
	const cursorData = decodeCursor(cursorStr);

	// Si on a reçu un username mais pas d'ID, on cherche l'ID
	if (!authorId && username) {
		const u = await getUserByUsername(username);
		if (u) authorId = u.id;
	}

	if (!authorId) return json({ error: 'Auteur manquant' }, { status: 400 });

	if (type === 'likes') {
		if (!viewerId) {
			return json({ error: 'Authentification requise' }, { status: 401 });
		}
		if (viewerId !== authorId) {
			return json(
				{ error: 'Accès refusé : les publications aimées sont privées.' },
				{ status: 403 }
			);
		}
	}

	try {
		let result;
		if (type === 'likes' && viewerId) {
			result = await getLikedPosts(viewerId, authorId, numberOfPost, cursorData);
		} else {
			result = await getProfilePosts(viewerId, authorId, numberOfPost, cursorData, sort, {
				fallbackOrigin: url.origin
			});
		}

		return json({
			posts: result.posts,
			nextCursor: encodeCursor(result.nextCursor)
		});
	} catch (error) {
		console.error('Erreur infinite scroll:', error);
		return json({ error: 'Erreur serveur' }, { status: 500 });
	}
};
