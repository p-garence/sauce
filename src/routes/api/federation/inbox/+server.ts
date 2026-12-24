/**
 * @module routes/api/federation/inbox/+server
 * @description Réception des événements fédérés signés Ed25519 (Follow, Post, Like, Comment, DM) depuis des instances amies ou externes non bannies.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	ensureFederationInboxHandlersRegistered,
	handleIncomingInboxEvent
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request }) => {
	ensureFederationInboxHandlersRegistered();
	const result = await handleIncomingInboxEvent(request);
	return json(result.body, { status: result.status });
};
