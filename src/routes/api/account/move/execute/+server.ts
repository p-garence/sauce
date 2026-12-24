/**
 * @module routes/api/account/move/execute/+server
 * @description Exécute la migration fédérée (`AccountMoved`) après vérification du mot de passe et du jeton signé par la nouvelle instance.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { executeAccountMove } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json()) as {
			targetHandle?: string;
			targetDomain?: string;
			moveToken?: string;
			password?: string;
		};
		const result = await executeAccountMove({
			userId: session.user.id,
			targetHandle: body?.targetHandle || '',
			targetDomain: body?.targetDomain || '',
			moveToken: body?.moveToken || '',
			password: body?.password || '',
			fallbackOrigin: url.origin
		});
		return json({ success: true, ...result });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Erreur lors de la migration du compte.' },
			{ status: 400 }
		);
	}
};
