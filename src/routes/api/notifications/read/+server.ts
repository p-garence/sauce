import { requireApiSession } from '$lib/server/auth';
import { markNotificationsAsRead } from '$lib/server/notifications';
import { isValidUuid } from '$lib/utils/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const specificId = url.searchParams.get('id');

	if (specificId && !isValidUuid(specificId)) {
		return new Response('Bad request', { status: 400 });
	}

	await markNotificationsAsRead(session.user.id, specificId);
	return new Response('OK');
};
