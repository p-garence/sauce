/**
 * @module routes/api/federation/actor/+server
 * @description Expose la carte d'acteur d'un utilisateur local (`?username=...`) aux instances distantes
 * authentifiées (Ed25519) pour permettre la recherche à la demande `@pseudo@domaine.tld`.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getLocalActorCard, verifyIncomingSignedGetRequest } from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const auth = await verifyIncomingSignedGetRequest(request, url);
	if (!auth.ok) {
		return json({ error: auth.error }, { status: auth.status });
	}

	const username = url.searchParams.get('username') || '';
	const actor = await getLocalActorCard(username, url.origin);
	if (!actor) {
		return json({ error: 'Utilisateur introuvable.' }, { status: 404 });
	}

	return json({ actor });
};
