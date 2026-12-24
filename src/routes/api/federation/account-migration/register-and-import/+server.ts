/**
 * @module routes/api/federation/account-migration/register-and-import/+server
 * @description Crée un compte via clé d'invitation, importe l'archive portable et retourne un `MoveTargetToken` signé Ed25519.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	handleIncomingRegisterAndImport,
	verifyIncomingFederationRequest
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	try {
		const { senderDomain, payload } = await verifyIncomingFederationRequest({
			request,
			expectedPath: '/api/federation/account-migration/register-and-import',
			requireFederationEnabled: true,
			requireAlly: false
		});

		const sourceHandle =
			typeof payload.sourceHandle === 'string' ? payload.sourceHandle.trim().toLowerCase() : '';
		if (!sourceHandle.endsWith(`@${senderDomain}`)) {
			return json({ error: 'Incohérence anti-spoofing sur le compte source.' }, { status: 403 });
		}

		const result = await handleIncomingRegisterAndImport({
			inviteCode: typeof payload.inviteCode === 'string' ? payload.inviteCode : '',
			username: typeof payload.username === 'string' ? payload.username : '',
			email: typeof payload.email === 'string' ? payload.email : '',
			password: typeof payload.password === 'string' ? payload.password : '',
			sourceHandle,
			archiveBase64: typeof payload.archiveBase64 === 'string' ? payload.archiveBase64 : '',
			fallbackOrigin: url.origin
		});

		return json(result);
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'Erreur lors de la création et importation du compte.'
			},
			{ status: 400 }
		);
	}
};
