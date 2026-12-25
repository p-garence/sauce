import { requireApiSession } from '#lib/server/auth.ts';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getChatMessageHistory } from '#lib/server/chat/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const settings = await getInstanceSettings();
	const perChat = settings.performanceSettings.messagesPerChat;

	const chatId = url.searchParams.get('chatId');
	const beforeDate = url.searchParams.get('before');

	if (!chatId || !isValidUuid(chatId) || !beforeDate) {
		return json({ error: 'Paramètres manquants ou invalides' }, { status: 400 });
	}

	const dateLimit = new Date(beforeDate);
	if (Number.isNaN(dateLimit.getTime())) {
		return json({ error: 'Date invalide' }, { status: 400 });
	}

	const result = await getChatMessageHistory({
		chatId,
		userId: session.user.id,
		beforeDate: dateLimit,
		limit: perChat
	});

	if (!result) {
		return json({ error: 'Accès refusé' }, { status: 403 });
	}

	return json(result);
};
