/**
 * @module routes/api/federation/directory/+server
 * @auth Signature HTTP Ed25519 (instance distante vérifiée)
 * @description Expose l'annuaire des profils publics locaux pour la synchronisation inter-instances.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getLocalPublicDirectory,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	try {
		await verifyIncomingFederationRequest({
			request,
			expectedPath: `${url.pathname}${url.search}`,
			requireAlly: true
		});

		const rawLimit = Number(url.searchParams.get('limit') ?? '200');
		const limit = Number.isFinite(rawLimit) ? rawLimit : 200;
		const directory = await getLocalPublicDirectory({
			fallbackOrigin: url.origin,
			limit
		});

		return json(directory, {
			headers: {
				'Cache-Control': 'private, max-age=60'
			}
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Accès annuaire refusé.';
		return json({ success: false, error: message }, { status: 403 });
	}
};
