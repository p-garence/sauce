/**
 * @module routes/api/account/move/migrate-with-invite/+server
 * @description Exécute la migration complète d'un compte en 1 clic vers une autre instance à l'aide d'une clé d'invitation.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { executeInviteMigrationOnSource } from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const body = (await request.json()) as {
			targetDomain?: string;
			inviteCode?: string;
			newUsername?: string;
			newEmail?: string;
			newPassword?: string;
			currentPassword?: string;
		};

		const result = await executeInviteMigrationOnSource({
			userId: session.user.id,
			targetDomain: body?.targetDomain || '',
			inviteCode: body?.inviteCode || '',
			newUsername: body?.newUsername || '',
			newEmail: body?.newEmail || '',
			newPassword: body?.newPassword || '',
			currentPassword: body?.currentPassword || '',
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
