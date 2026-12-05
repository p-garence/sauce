import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '$lib/server/auth';
import { listUserDrafts, saveUserDraft } from '$lib/server/drafts';
import type { PostVisibility, PublishLayoutItem } from '$lib/types';

export const GET: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	const drafts = await listUserDrafts(session.user.id);
	return json({ drafts });
};

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	try {
		const formData = await request.formData();

		const draftId = (formData.get('draftId') as string)?.trim() || null;
		const caption = (formData.get('caption') as string) ?? null;
		const visibility = ((formData.get('visibility') as string) || 'public') as PostVisibility;
		const groupId = (formData.get('groupId') as string)?.trim() || null;
		const iconSetId = (formData.get('iconSetId') as string)?.trim() || null;
		const emojiSetId = (formData.get('emojiSetId') as string)?.trim() || null;

		const layoutRaw = (formData.get('layout') as string) || '[]';
		const customTagsRaw = (formData.get('customTags') as string) || '[]';
		const removedTagsRaw = (formData.get('removedTags') as string) || '[]';

		const layout = JSON.parse(layoutRaw) as PublishLayoutItem[];
		const customTags = JSON.parse(customTagsRaw) as string[];
		const removedTags = JSON.parse(removedTagsRaw) as string[];
		const files = formData.getAll('media') as File[];

		const draft = await saveUserDraft({
			draftId,
			authorId: session.user.id,
			caption,
			customTags: Array.isArray(customTags) ? customTags : [],
			removedTags: Array.isArray(removedTags) ? removedTags : [],
			visibility,
			groupId,
			layout: Array.isArray(layout) ? layout : [],
			files,
			iconSetId,
			emojiSetId
		});

		const drafts = await listUserDrafts(session.user.id);
		return json({ success: true, draft, drafts });
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du brouillon.';
		return json({ success: false, message }, { status: 400 });
	}
};
