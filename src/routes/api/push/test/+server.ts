import { json } from '@sveltejs/kit';
import { requireApiSession } from '#lib/server/auth.ts';
import { sendPushNotification } from '#lib/server/push.ts';
import { tServer } from '#lib/server/i18nContext.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const session = await requireApiSession(request);
	const locale = locals.locale;

	await sendPushNotification(session.user.id, {
		title: tServer(locale, 'server.push.testTitle'),
		body: tServer(locale, 'server.push.testBody'),
		url: '/parametres',
		tag: 'test-push'
	});

	return json({ success: true, message: tServer(locale, 'server.push.testSuccess') });
};
