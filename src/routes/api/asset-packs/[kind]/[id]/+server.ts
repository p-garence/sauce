/**
 * @module routes/api/asset-packs/[kind]/[id]/+server
 * @description API générique : lecture (`GET`), mise à jour (`PATCH`) et suppression (`DELETE`) d'un pack.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	AssetPackError,
	assertAssetPackKind,
	deleteAssetPack,
	getAssetPackById,
	updateAssetPack
} from '#lib/server/assetPacks/index.ts';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const pack = await getAssetPackById(params.id, kind);
		if (!pack) {
			return json({ error: 'Pack introuvable.' }, { status: 404 });
		}
		if (!pack.isPublished && !pack.isInstanceDefault && pack.ownerId !== locals.user.id) {
			return json({ error: 'Accès refusé.' }, { status: 403 });
		}
		return json(pack);
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs/[id] GET]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const body = await request.json();
		const updated = await updateAssetPack(locals.user.id, kind, params.id, {
			name: body?.name,
			description: body?.description,
			payload: body?.payload
		});
		return json(updated);
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs/[id] PATCH]', err);
		return json({ error: 'Erreur lors de la mise à jour.' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Non autorisé.' }, { status: 401 });
	}
	try {
		const kind = assertAssetPackKind(params.kind);
		const res = await deleteAssetPack(locals.user.id, kind, params.id);
		return json({ success: true, ...res });
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API asset-packs/[id] DELETE]', err);
		return json({ error: 'Erreur lors de la suppression.' }, { status: 500 });
	}
};
