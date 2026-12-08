import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingFriendRevoke,
	verifyIncomingFederationRequest
} from '$lib/server/federation';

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
