import { redirect, json } from '@sveltejs/kit';
import { requireSession, requireApiSession } from '#lib/server/auth.ts';
import { getOrCreateDirectChatWithDetails } from '#lib/server/chat/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, url }) => {
	const session = await requireSession(request);

	if (params.username === 'serveur') {
		throw redirect(303, '/profil/serveur');
	}

	const isEncrypted = url.searchParams.get('encrypted') === 'true';
	const { chatId, isNew } = await getOrCreateDirectChatWithDetails(
		session.user.id,
		params.username,
		isEncrypted
	);

	if (url.searchParams.get('format') === 'json') {
		return json({ chatId, isNew });
	}

	throw redirect(303, `/chat/${chatId}`);
};

export const POST: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);

	if (params.username === 'serveur') {
		return json({ error: 'Action non permise' }, { status: 400 });
	}

	const body = await request.json().catch(() => ({}));
	const isEncrypted = Boolean(body?.isEncrypted);

	const { chatId, isNew } = await getOrCreateDirectChatWithDetails(
		session.user.id,
		params.username,
		isEncrypted
	);

	return json({ chatId, isNew });
};
