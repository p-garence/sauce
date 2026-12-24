import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { clearAllNotifications } from '#lib/server/notifications.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	try {
		await clearAllNotifications(session.user.id);
		return json({ success: true });
	} catch (error) {
		console.error('Erreur nettoyage:', error);
		return json({ error: 'Erreur interne' }, { status: 500 });
	}
};
