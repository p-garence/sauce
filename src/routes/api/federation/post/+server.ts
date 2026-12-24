/**
 * @module routes/api/federation/post/+server
 * @description Expose un post public local (`?id=<uuid>`) aux instances distantes signées Ed25519
 * pour permettre l'ouverture « Voir sur mon instance » et la matérialisation à la volée dans l'application.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getLocalPublicFederatedPostPayload,
	verifyIncomingSignedGetRequest
} from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const auth = await verifyIncomingSignedGetRequest(request, url);
	if (!auth.ok) {
		return json({ error: auth.error }, { status: auth.status });
	}

	const postId = url.searchParams.get('id')?.trim() || '';
	const payload = await getLocalPublicFederatedPostPayload(postId, url.origin);
	if (!payload) {
		return json({ error: 'Publication publique introuvable.' }, { status: 404 });
	}

	return json(payload);
};
