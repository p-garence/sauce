/**
 * @module routes/admin/users/+page.server
 * @description Contrôleur serveur de gestion des utilisateurs de l'instance.
 */

import { fail, isHttpError } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import {
	assertAdmin,
	assertOwner,
	getAdminUsers,
	toggleUserBan,
	updateUserRole,
	updateUserNameByAdmin,
	addInvitesToUser,
	updateUserQuota
} from '#lib/server/admin.ts';
import { auth } from '#lib/server/auth.ts';
import { getUserById } from '#lib/server/users.ts';
import { canManageTargetUser } from '#lib/permissions/roles.ts';

function getErrorMessage(err: unknown): string {
	if (isHttpError(err)) return err.body.message;
	return err instanceof Error ? err.message : 'Une erreur est survenue';
}

function getErrorStatus(err: unknown): number {
	return isHttpError(err) ? err.status : 400;
}

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);
	const allUsers = await getAdminUsers();
	return {
		users: allUsers,
		currentUserId: locals.user?.id,
		currentUserRole: locals.user?.role
	};
};

export const actions: Actions = {
	sendResetPassword: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		if (!userId) {
			return fail(400, { message: 'Identifiant utilisateur manquant.' });
		}

		const targetUser = await getUserById(userId);

		if (!targetUser || !targetUser.email) {
			return fail(404, { message: 'Utilisateur ou adresse email introuvable.' });
		}
		if (!canManageTargetUser(locals.user, targetUser)) {
			return fail(403, { message: 'Permissions insuffisantes pour modifier ce compte.' });
		}

		try {
			await auth.api.requestPasswordReset({
				body: {
					email: targetUser.email
				},
				headers: request.headers
			});

			return {
				success: true,
				message: `Email de réinitialisation envoyé avec succès à ${targetUser.email}.`
			};
		} catch (err) {
			console.error('Erreur sendResetPassword:', err);
			return fail(500, { message: getErrorMessage(err) });
		}
	},

	toggleBan: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		try {
			const res = await toggleUserBan(locals.user!, userId);
			return {
				success: true,
				message: res.isBanned
					? 'Compte utilisateur banni avec succès.'
					: 'Compte utilisateur débanni avec succès.'
			};
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	makeAdmin: async ({ request, locals }) => {
		assertOwner(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		try {
			await updateUserRole(locals.user!, userId, 'admin');
			return { success: true, message: 'Utilisateur promu administrateur avec succès.' };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	updateRole: async ({ request, locals }) => {
		assertOwner(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		const role = (form.get('role') as string) || 'admin';
		try {
			await updateUserRole(locals.user!, userId, role);
			return { success: true, message: `Rôle mis à jour vers "${role}".` };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	updateName: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		const newName = form.get('newName') as string;
		try {
			await updateUserNameByAdmin(locals.user!, userId, newName);
			return { success: true, message: 'Nom mis à jour avec succès.' };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	addInvites: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		const countRaw = form.get('count');
		const count = countRaw ? parseInt(countRaw as string, 10) : 5;
		const finalCount = Number.isNaN(count) ? 5 : count;
		try {
			await addInvitesToUser(locals.user!, userId, finalCount);
			return {
				success: true,
				message: `${finalCount} clés d'invitation ajoutées avec succès.`
			};
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	updateQuota: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const form = await request.formData();
		const userId = form.get('userId') as string;
		const quotaGBRaw = form.get('quotaGB');
		const quotaBytesRaw = form.get('quotaBytes');
		let quotaBytes = 0;
		if (quotaGBRaw !== null && quotaGBRaw !== '') {
			const gb = parseFloat(quotaGBRaw as string);
			if (Number.isNaN(gb) || gb < 0) {
				return fail(400, { message: 'Quota invalide.' });
			}
			quotaBytes = Math.round(gb * 1024 * 1024 * 1024);
		} else if (quotaBytesRaw !== null && quotaBytesRaw !== '') {
			quotaBytes = parseInt(quotaBytesRaw as string, 10);
		}
		try {
			await updateUserQuota(locals.user!, userId, quotaBytes);
			return { success: true };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	}
};
