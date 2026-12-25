import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { getUserNotifications } from '#lib/server/notifications.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const settings = await getInstanceSettings();
	const perLoad = settings.performanceSettings.notificationsPerLoad;
	const cursor = url.searchParams.get('cursor');
	const cursorDate = cursor ? new Date(cursor) : null;
	const validCursorDate = cursorDate && !Number.isNaN(cursorDate.getTime()) ? cursorDate : null;

	const data = await getUserNotifications(session.user.id, perLoad, validCursorDate);
	return json(data);
};
