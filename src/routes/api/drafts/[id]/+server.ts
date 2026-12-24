import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { getUserDraft, deleteUserDraft, listUserDrafts } from '#lib/server/drafts.ts';

export const GET: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const draft = await getUserDraft(params.id, session.user.id);

	if (!draft) {
		return json({ error: 'Brouillon introuvable.' }, { status: 404 });
	}

	return json({ draft });
};

export const DELETE: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const deleted = await deleteUserDraft(params.id, session.user.id);

	if (!deleted) {
		return json({ error: 'Brouillon introuvable.' }, { status: 404 });
	}

	const drafts = await listUserDrafts(session.user.id);
	return json({ success: true, drafts });
};
