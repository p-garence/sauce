/**
 * @module routes/api/account/move/preview/+server
 * @description Pré-vérifie la compatibilité d'une migration fédérée (statut cible, instances bannies, nombre d'abonnés transférables/exclus).
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { previewAccountMove } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json()) as { targetHandle?: string };
		const preview = await previewAccountMove({
			userId: session.user.id,
			targetHandle: body?.targetHandle || '',
			fallbackOrigin: url.origin
		});
		return json({ success: true, preview });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Erreur lors de la pré-vérification.' },
			{ status: 400 }
		);
	}
};
