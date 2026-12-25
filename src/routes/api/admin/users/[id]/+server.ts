/**
 * @module routes/api/admin/users/[id]/+server
 * @auth Administrateur (requireApiSession + assertAdmin)
 * @description Modifie un utilisateur (rôle réservé owner, bannissement, quota, nom, invitations).
 */

import { isHttpError, json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import {
	assertAdmin,
	toggleUserBan,
	updateUserRole,
	updateUserNameByAdmin,
	addInvitesToUser,
	updateUserQuota
} from '#lib/server/admin.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ request, params }) => {
	const session = await requireApiSession(request);
	assertAdmin(session.user);
	const targetUserId = params.id;

	const body = await request.json();

	try {
		const results: Record<string, unknown> = {};

		if ('isBanned' in body) {
			results.ban = await toggleUserBan(session.user, targetUserId, body.isBanned);
		}

		if ('role' in body) {
			results.role = await updateUserRole(
				session.user,
				targetUserId,
				body.role as 'admin' | 'user'
			);
		}

		if ('name' in body) {
			results.name = await updateUserNameByAdmin(session.user, targetUserId, body.name);
		}

		if ('addInvites' in body) {
			results.invites = await addInvitesToUser(session.user, targetUserId, Number(body.addInvites));
		}

		if ('storageQuotaBytes' in body) {
			results.quota = await updateUserQuota(
				session.user,
				targetUserId,
				Number(body.storageQuotaBytes)
			);
		}

		return json({ success: true, ...results });
	} catch (error: unknown) {
		if (isHttpError(error)) {
			return json({ error: error.body.message }, { status: error.status });
		}
		console.error('Erreur patch admin user:', error);
		const message = error instanceof Error ? error.message : 'Erreur serveur';
		return json({ error: message }, { status: 400 });
	}
};
