/**
 * @module routes/api/federation/account-migration/preflight/+server
 * @description Pré-vérification fédérée (clé d'invitation, disponibilité du pseudo/e-mail et quota disque) avant une migration de compte en 1 clic.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingMigrationPreflight,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	try {
		const { payload } = await verifyIncomingFederationRequest({
			request,
			expectedPath: '/api/federation/account-migration/preflight',
			requireFederationEnabled: true,
			requireAlly: false
		});

		const result = await handleIncomingMigrationPreflight({
			inviteCode: typeof payload.inviteCode === 'string' ? payload.inviteCode : '',
			username: typeof payload.username === 'string' ? payload.username : '',
			email: typeof payload.email === 'string' ? payload.email : '',
			requiredBytes: typeof payload.requiredBytes === 'number' ? payload.requiredBytes : 0,
			fallbackOrigin: url.origin
		});

		return json(result);
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Erreur lors de la pré-vérification.' },
			{ status: 400 }
		);
	}
};
