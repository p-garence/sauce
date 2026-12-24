/**
 * @module routes/api/federation/media/+server
 * @auth Session utilisateur locale (contrôle d'accès SSRF-safe + cache disque)
 * @description Proxy média inter-instances signant les requêtes vers les domaines fédérés autorisés.
 */

import type { RequestHandler } from './$types';
import { proxyFederatedMedia } from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request, url, locals }) => {
	const domain = url.searchParams.get('domain');
	const mediaPath = url.searchParams.get('path');

	if (!domain || !mediaPath) {
		return new Response('Paramètres domain et path requis.', { status: 400 });
	}

	try {
		return await proxyFederatedMedia({
			rawDomain: domain,
			rawPath: mediaPath,
			viewerId: locals.user?.id ?? null,
			fallbackOrigin: url.origin,
			rangeHeader: request.headers.get('range')
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Erreur proxy média fédéré.';
		return new Response(message, { status: 400 });
	}
};
