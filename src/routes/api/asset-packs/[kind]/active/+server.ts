/**
 * @module routes/api/asset-packs/[kind]/active/+server
 * @description Retourne les packs actuellement actifs pour l'utilisateur connecté (incluant défauts d'instance non désactivés).
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	AssetPackError,
	assertAssetPackKind,
	getActivePacksForUser
} from '#lib/server/assetPacks/index.ts';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const packs = await getActivePacksForUser(locals.user.id, kind);
		return json({ kind, packs });
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs/active GET]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};
