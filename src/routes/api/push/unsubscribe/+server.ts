import { json, error } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { deletePushSubscription } from '#lib/server/push.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	const body = await request.json().catch(() => null);
	if (!body || !body.endpoint) {
		throw error(400, 'Endpoint manquant');
	}

	try {
		await deletePushSubscription(session.user.id, body.endpoint);

		return json({ success: true, message: 'Appareil désabonné des notifications' });
	} catch (err) {
		console.error('[WebPush] Erreur désabonnement:', err);
		throw error(500, 'Impossible de désabonner cet appareil');
	}
};
