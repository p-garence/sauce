import { requireApiSession } from '#lib/server/auth.ts';
import { markChatAsRead } from '#lib/server/chat/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	const body = (await request.json().catch(() => ({}))) as { chatId?: unknown };
	const chatId = typeof body?.chatId === 'string' ? body.chatId : '';

	if (!chatId || !isValidUuid(chatId)) return new Response('Bad request', { status: 400 });

	await markChatAsRead(chatId, session.user.id);

	return new Response(JSON.stringify({ success: true }), {
		headers: { 'Content-Type': 'application/json' }
	});
};
