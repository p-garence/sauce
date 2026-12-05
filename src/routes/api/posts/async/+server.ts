import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '$lib/server/auth';
import { enqueueAsyncPublish } from '$lib/server/publishJobs';
import { parseTagsInput } from '$lib/utils/validation';
import type { PostVisibility, PublishLayoutItem } from '$lib/types';

export const POST: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	try {
		const formData = await request.formData();

		const caption = (formData.get('caption') as string)?.trim() || null;
		const explicitTags = parseTagsInput(formData.get('tags'));
		const visibility = formData.get('visibility') as PostVisibility;
		const groupId = (formData.get('groupId') as string)?.trim() || null;
		const iconSetId = (formData.get('iconSetId') as string)?.trim() || null;
		const emojiSetId = (formData.get('emojiSetId') as string)?.trim() || null;
		const draftId = (formData.get('draftId') as string)?.trim() || null;

		const layoutJson = (formData.get('layout') as string) || '[]';
		const layout = JSON.parse(layoutJson) as PublishLayoutItem[];
		const rawFiles = (formData.getAll('media') as File[]).filter((file) => file && file.size > 0);

		const job = enqueueAsyncPublish({
			authorId: session.user.id,
			caption,
			explicitTags,
			visibility,
			groupId,
			layout,
			files: rawFiles,
			iconSetId,
			emojiSetId,
			draftId
		});

		return json({ success: true, jobId: job.id }, { status: 202 });
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Erreur lors du lancement de la publication.';
		return json({ success: false, message }, { status: 400 });
	}
};
