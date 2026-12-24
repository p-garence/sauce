/**
 * @module routes/api/federation/friend-request/+server
 * @auth Signature HTTP Ed25519 (verifyIncomingFederationRequest)
 * @description Reçoit une demande d'amitié entrante depuis une autre instance Sauce Social.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingFriendRequest,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { manifest } = await verifyIncomingFederationRequest({
			request,
			expectedPath: '/api/federation/friend-request'
		});
		const result = await handleIncomingFriendRequest(manifest);
		return json({ success: true, status: result.status });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Requête de fédération refusée.';
		return json({ success: false, error: message }, { status: 403 });
	}
};
