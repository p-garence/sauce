/**
 * @module routes/admin/permissions/+page.server
 * @description Contrôleur serveur de gestion des permissions, rôles et nomination des administrateurs.
 */

import { fail, isHttpError } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	assertAdmin,
	assertOwner,
	getAdminRoleDistribution,
	getAdminUsers,
	updateUserRole
} from '#lib/server/admin.ts';
import { isOwner } from '#lib/permissions/roles.ts';

function getErrorMessage(err: unknown): string {
	if (isHttpError(err)) return err.body.message;
	return err instanceof Error ? err.message : 'Une erreur est survenue.';
}

function getErrorStatus(err: unknown): number {
	return isHttpError(err) ? err.status : 400;
}

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const [roleDistribution, allUsers] = await Promise.all([
		getAdminRoleDistribution(),
		getAdminUsers()
	]);

	const staffUsers = allUsers
		.filter((u) => u.role === 'owner' || u.role === 'admin')
		.sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0))
		.map((u) => ({
			id: u.id,
			username: u.username,
			name: u.name,
			email: u.email,
			image: u.image,
			role: u.role
		}));

	const eligibleMembers = isOwner(locals.user?.role)
		? allUsers
				.filter((u) => u.role === 'user' && !u.isBanned)
				.map((u) => ({
					id: u.id,
					username: u.username,
					name: u.name,
					email: u.email
				}))
		: [];

	return {
		roleDistribution,
		staffUsers,
		eligibleMembers
	};
};

export const actions: Actions = {
	promoteAdmin: async ({ request, locals }) => {
		assertOwner(locals.user);
		const form = await request.formData();
		const userId = String(form.get('userId') || '').trim();
		if (!userId) {
			return fail(400, { message: 'Veuillez sélectionner un membre.' });
		}
		try {
			await updateUserRole(locals.user!, userId, 'admin');
			return { success: true, message: 'Membre nommé administrateur avec succès.' };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	},

	revokeAdmin: async ({ request, locals }) => {
		assertOwner(locals.user);
		const form = await request.formData();
		const userId = String(form.get('userId') || '').trim();
		if (!userId) {
			return fail(400, { message: 'Identifiant utilisateur manquant.' });
		}
		try {
			await updateUserRole(locals.user!, userId, 'user');
			return { success: true, message: 'Droits administrateur retirés avec succès.' };
		} catch (err) {
			return fail(getErrorStatus(err), { message: getErrorMessage(err) });
		}
	}
};
