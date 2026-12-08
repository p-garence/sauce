import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingFriendAccept,
	verifyIncomingFederationRequest
} from '$lib/server/federation';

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
