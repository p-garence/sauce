/**
 * @module routes/api/federation/friend-accept/+server
 * @auth Signature HTTP Ed25519 (verifyIncomingFederationRequest)
 * @description Reçoit la confirmation d'acceptation d'une demande d'amitié par une instance distante.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingFriendAccept,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { manifest } = await verifyIncomingFederationRequest({
			request,
			expectedPath: '/api/federation/friend-accept'
		});
		await handleIncomingFriendAccept(manifest);
		return json({ success: true, status: 'accepted' });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Confirmation refusée.';
		return json({ success: false, error: message }, { status: 403 });
	}
};
