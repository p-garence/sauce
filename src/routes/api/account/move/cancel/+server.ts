/**
 * @module routes/api/account/move/cancel/+server
 * @description Annule la redirection de migration active sur le compte connecté.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { cancelAccountMove } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	await cancelAccountMove(session.user.id);
	return json({ success: true });
};
