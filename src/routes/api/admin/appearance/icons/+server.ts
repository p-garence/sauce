/**
 * @module routes/api/admin/appearance/icons/+server
 * @auth Administrateur (assertAdmin)
 * @description Met à jour les packs d'icônes intégrés autorisés et le pack par défaut de l'instance.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertAdmin } from '#lib/server/admin.ts';
import { updateInstanceIconSettings } from '#lib/server/instance/instanceSettings.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	assertAdmin(locals.user);

	try {
		const body = await request.json();
		const updated = await updateInstanceIconSettings({
			allowedBuiltinIconPacks: body.allowedBuiltinIconPacks || ['lucide', 'original'],
			defaultIconPack: body.defaultIconPack || 'lucide'
		});

		return json({ success: true, settings: updated });
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : 'Erreur lors de la mise à jour des icônes';
		return json({ error: msg }, { status: 400 });
	}
};
