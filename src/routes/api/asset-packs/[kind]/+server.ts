/**
 * @module routes/api/asset-packs/[kind]/+server
 * @description API générique : lister la bibliothèque utilisateur (`GET`) et créer un pack (`POST`) pour un type donné.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	AssetPackError,
	assertAssetPackKind,
	createAssetPack,
	getUserPackLibrary
} from '#lib/server/assetPacks/index.ts';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const library = await getUserPackLibrary(locals.user.id, kind);
		return json(library);
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs GET]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const body = await request.json();
		const created = await createAssetPack(locals.user.id, kind, {
			name: body?.name,
			description: body?.description,
			payload: body?.payload
		});
		return json(created, { status: 201 });
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs POST]', err);
		return json({ error: 'Erreur lors de la création du pack.' }, { status: 500 });
	}
};
