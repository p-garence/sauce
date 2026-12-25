/**
 * @module routes/admin/updates/+page.server
 * @description Contrôleur serveur pour la gestion des mises à jour de l'instance dans la console d'administration.
 */

import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { assertAdmin } from '#lib/server/admin.ts';
import { getAllBackupConfigs } from '#lib/server/backup/index.ts';
import {
	checkRemoteUpdate,
	getUpdaterConfigStatus,
	triggerInstanceUpdate
} from '#lib/server/instance/updates.ts';

export const load: PageServerLoad = async ({ locals }) => {
	assertAdmin(locals.user);

	const [updateCheck, configStatus, backupConfigs] = await Promise.all([
		checkRemoteUpdate(),
		Promise.resolve(getUpdaterConfigStatus()),
		getAllBackupConfigs()
	]);

	const activeBackupCount = backupConfigs.filter(
		(c) => c.enabled && c.webdavUrl && c.webdavUsername && c.webdavPassword
	).length;

	return {
		updateCheck,
		configStatus,
		activeBackupCount
	};
};

export const actions: Actions = {
	/**
	 * Vérifie manuellement la présence d'une nouvelle version sur le serveur de mise à jour.
	 */
	checkUpdate: async ({ locals }) => {
		assertAdmin(locals.user);
		const updateCheck = await checkRemoteUpdate();

		if (updateCheck.error) {
			return fail(400, {
				success: false,
				action: 'checkUpdate',
				message: updateCheck.error,
				updateCheck
			});
		}

		const statusMsg = updateCheck.hasUpdate
			? `Nouvelle version v${updateCheck.latest?.version} disponible.`
			: `Votre instance est à jour (v${updateCheck.current.version}).`;

		return {
			success: true,
			action: 'checkUpdate',
			message: statusMsg,
			updateCheck
		};
	},

	/**
	 * Déclenche la mise à jour de l'instance via le service Watchtower.
	 */
	applyUpdate: async ({ request, locals }) => {
		assertAdmin(locals.user);
		const formData = await request.formData();
		const runBackupFirst = formData.get('runBackupFirst') === 'true';

		const result = await triggerInstanceUpdate({ runBackupFirst });
		if (!result.success) {
			return fail(500, {
				success: false,
				action: 'applyUpdate',
				message: result.message
			});
		}

		return {
			success: true,
			action: 'applyUpdate',
			updateTriggered: true,
			message: result.message
		};
	}
};
