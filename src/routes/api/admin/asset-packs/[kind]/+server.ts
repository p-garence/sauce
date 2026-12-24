/**
 * @module routes/api/admin/asset-packs/[kind]/+server
 * @description API admin générique : lister les packs d'un type, définir les défauts d'instance et pousser un pack 1× aux utilisateurs existants.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertAdmin } from '#lib/server/admin.ts';
import {
	AssetPackError,
	adminListPacksForKind,
	adminPushPackToExistingUsers,
	adminSetDefaultPacks,
	assertAssetPackKind
} from '#lib/server/assetPacks/index.ts';

export const GET: RequestHandler = async ({ locals, params }) => {
	assertAdmin(locals.user);
	try {
		const kind = assertAssetPackKind(params.kind);
		const packs = await adminListPacksForKind(kind);
		return json({ kind, packs });
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API admin asset-packs GET]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	assertAdmin(locals.user);
	try {
		const kind = assertAssetPackKind(params.kind);
		const body = await request.json();

		if (body?.action === 'pushToExistingUsers') {
			if (typeof body.packId !== 'string' || !body.packId.trim()) {
				return json({ error: 'packId requis.' }, { status: 400 });
			}
			const result = await adminPushPackToExistingUsers(kind, body.packId.trim());
			return json({ success: true, ...result });
		}

		if (body?.action === 'setDefaults') {
			const packIds = Array.isArray(body.packIds) ? body.packIds : [];
			const result = await adminSetDefaultPacks(kind, packIds);
			return json({ success: true, ...result });
		}

		return json({ error: 'Action admin non reconnue.' }, { status: 400 });
	} catch (err) {
		if (err instanceof AssetPackError) {
			return json({ error: err.message }, { status: err.status });
		}
		console.error('[API admin asset-packs POST]', err);
		return json({ error: 'Erreur serveur.' }, { status: 500 });
	}
};
