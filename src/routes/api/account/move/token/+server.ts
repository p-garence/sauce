/**
 * @module routes/api/account/move/token/+server
 * @description Génère un jeton signé Ed25519 (`MoveTargetToken`) sur la nouvelle instance B pour autoriser la migration depuis un ancien compte.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { createMoveTargetTokenForUser } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json()) as { fromHandle?: string };
		const result = await createMoveTargetTokenForUser({
			userId: session.user.id,
			fromHandle: body?.fromHandle || '',
			fallbackOrigin: url.origin
		});
		return json({ success: true, ...result });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Erreur lors de la génération du jeton.' },
			{ status: 400 }
		);
	}
};
