/**
 * @module routes/api/account/move/check-invite/+server
 * @description Vérifie auprès d'une instance cible la compatibilité d'une migration en 1 clic (clé d'invitation, pseudo, e-mail, quota disque).
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { checkInviteMigrationOnSource } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json()) as {
			targetDomain?: string;
			inviteCode?: string;
			username?: string;
			email?: string;
		};

		const preflight = await checkInviteMigrationOnSource({
			userId: session.user.id,
			targetDomain: body?.targetDomain || '',
			inviteCode: body?.inviteCode || '',
			username: body?.username || '',
			email: body?.email || '',
			fallbackOrigin: url.origin
		});

		return json({ success: true, preflight });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Erreur lors de la vérification.' },
			{ status: 400 }
		);
	}
};
