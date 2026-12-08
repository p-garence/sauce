import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getLocalPublicFederationFeed,
	verifyIncomingFederationRequest
} from '$lib/server/federation';

export const GET: RequestHandler = async ({ request, url }) => {
	try {
		await verifyIncomingFederationRequest({
			request,
			expectedPath: `${url.pathname}${url.search}`,
			requireAlly: true
		});

		const rawLimit = Number(url.searchParams.get('limit') ?? '20');
		const limit = Number.isFinite(rawLimit) ? rawLimit : 20;
		const cursor = url.searchParams.get('cursor');
		const authorUsername = url.searchParams.get('author');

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
