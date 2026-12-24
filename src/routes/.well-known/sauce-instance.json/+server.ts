import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getLocalInstanceManifest } from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ url }) => {
	const manifest = await getLocalInstanceManifest(url.origin);

	return json(manifest, {
		headers: {
			'Cache-Control': 'public, max-age=60'
		}
	});
};
