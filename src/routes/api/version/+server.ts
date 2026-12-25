/**
 * @module routes/api/version/+server
 * @description Endpoint public de santé (healthcheck Docker) et de consultation de la version de l'instance.
 */

import { json } from '@sveltejs/kit';
import { getCurrentVersionInfo } from '#lib/server/instance/updates.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const versionInfo = getCurrentVersionInfo();
	return json(versionInfo, {
		headers: {
			'Cache-Control': 'no-store, no-cache, must-revalidate'
		}
	});
};
