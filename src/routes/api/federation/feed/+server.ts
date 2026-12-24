/**
 * @module routes/api/federation/feed/+server
 * @auth Signature HTTP Ed25519 (GET signé via verifyIncomingSignedGetRequest)
 * @description Expose le flux paginé des publications publiques locales pour les instances amies.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getLocalPublicFederationFeed,
	verifyIncomingSignedGetRequest
} from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const rawLimit = Number(url.searchParams.get('limit') ?? '20');
	const limit = Number.isFinite(rawLimit) ? rawLimit : 20;
	const cursor = url.searchParams.get('cursor');
	const authorUsername = url.searchParams.get('author')?.trim() || null;

	const auth = await verifyIncomingSignedGetRequest(request, url);
	if (!auth.ok) {
		return json({ success: false, error: auth.error }, { status: auth.status });
	}

	// Le flux global complet reste réservé aux instances amies ; les posts publics d'un auteur précis
	// (?author=pseudo) sont accessibles à toute instance fédérée non bannie.
	if (!authorUsername && !auth.isFriendInstance) {
		return json(
			{ success: false, error: 'Le flux global est réservé aux instances amies.' },
			{ status: 403 }
		);
	}

	try {
		const feed = await getLocalPublicFederationFeed({
			limit,
			cursor,
			authorUsername,
			fallbackOrigin: url.origin
		});

		return json(feed, {
			headers: {
				'Cache-Control': 'private, max-age=30'
			}
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Accès flux fédéré refusé.';
		return json({ success: false, error: message }, { status: 403 });
	}
};
