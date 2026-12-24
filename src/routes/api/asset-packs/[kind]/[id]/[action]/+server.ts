/**
 * @module routes/api/asset-packs/[kind]/[id]/[action]/+server
 * @description Actions utilisateur sur un pack : activate, save, like, publish, toggle-default-active.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	AssetPackError,
	assertAssetPackKind,
	publishAssetPack,
	toggleActivateAssetPack,
	toggleDefaultPackDisabled,
	toggleLikeAssetPack,
	toggleSaveAssetPack
} from '#lib/server/assetPacks/index.ts';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const packId = params.id;
		const action = params.action;

		switch (action) {
			case 'activate': {
				const body = await request.json().catch(() => ({}));
				const activate = body?.activate !== false;
				return json(await toggleActivateAssetPack(locals.user.id, kind, packId, activate));
			}
			case 'save':
				return json(await toggleSaveAssetPack(locals.user.id, kind, packId));
			case 'like':
				return json(await toggleLikeAssetPack(locals.user.id, kind, packId));
			case 'publish':
				return json(await publishAssetPack(locals.user.id, kind, packId));
			case 'toggle-default-active':
				return json(await toggleDefaultPackDisabled(locals.user.id, kind, packId));
			default:
				return json({ error: 'Action inconnue.' }, { status: 404 });
		}
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs action POST]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};
