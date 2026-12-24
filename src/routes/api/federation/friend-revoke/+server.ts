/**
 * @module routes/api/federation/friend-revoke/+server
 * @auth Signature HTTP Ed25519 (verifyIncomingFederationRequest)
 * @description Traite la révocation d'une relation d'amitié initiée par une instance distante.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingFriendRevoke,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { manifest } = await verifyIncomingFederationRequest({
			request,
			expectedPath: '/api/federation/friend-revoke',
			requireFederationEnabled: false
		});
		await handleIncomingFriendRevoke(manifest);
		return json({ success: true, status: 'none' });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Révocation refusée.';
		return json({ success: false, error: message }, { status: 403 });
	}
};
