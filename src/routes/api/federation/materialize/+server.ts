/**
 * @module routes/api/federation/materialize/+server
 * @description Matérialise à la volée un post public distant (`fed:<domaine>:<uuid>` ou `{ domain, remotePostId }`)
 * dans la base locale afin de permettre le like, le commentaire et la navigation interne immédiate.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { getPostById } from '#lib/server/posts/index.ts';
import {
	materializeRemotePublicPost,
	parseEphemeralFederatedPostId
} from '#lib/server/federation/index.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	await requireApiSession(request);

	const body = (await request.json().catch(() => ({}))) as {
		postId?: string;
		domain?: string;
		remotePostId?: string;
	};

	let domain = typeof body.domain === 'string' ? body.domain.trim() : '';
	let remotePostId = typeof body.remotePostId === 'string' ? body.remotePostId.trim() : '';

	if ((!domain || !remotePostId) && typeof body.postId === 'string') {
		const parsed = parseEphemeralFederatedPostId(body.postId.trim());
		if (parsed) {
			domain = parsed.domain;
			remotePostId = parsed.remotePostId;
		}
	}

	if (!domain || !remotePostId) {
		return json({ error: 'Identifiant de post distant invalide.' }, { status: 400 });
	}

	try {
		const localPostId = await materializeRemotePublicPost({
			domain,
			remotePostId,
			fallbackOrigin: url.origin,
			forceRefresh: true
		});
		if (!localPostId) {
			return json(
				{ error: 'Impossible de récupérer cette publication distante.' },
				{ status: 404 }
			);
		}
		const materialized = await getPostById(localPostId);
		return json({
			localPostId,
			attachedPackId: materialized?.attachedPackId ?? null
		});
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Erreur lors de la matérialisation du post distant.';
		return json({ error: message }, { status: 400 });
	}
};
