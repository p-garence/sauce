/**
 * @module routes/api/posts/[id]/async/+server
 * @description Lance la mise à jour asynchrone d'une publication existante (upload vidéo / encodage FFmpeg en arrière-plan).
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '$lib/server/auth';
import { enqueueAsyncPostUpdate } from '$lib/server/publishJobs';
import { isValidUuid, parseTagsInput } from '$lib/utils/validation';

export const POST: RequestHandler = async ({ request, params }) => {
	const postId = params.id;
	if (!isValidUuid(postId)) {
		return json({ success: false, message: 'Post introuvable.' }, { status: 404 });
	}

	const session = await requireApiSession(request);

	try {
		const formData = await request.formData();

		const caption = (formData.get('caption') as string)?.trim() || null;
		const explicitTags = parseTagsInput(formData.get('tags'));
		const rawVisibility = (formData.get('visibility') as string) || null;
		const rawGroupId = (formData.get('groupId') as string)?.trim() || null;
		const rawIconSetId = (formData.get('iconSetId') as string)?.trim() || null;
		const rawEmojiSetId = (formData.get('emojiSetId') as string)?.trim() || null;

		const layoutJson = (formData.get('layout') as string) || '[]';
		const layout = JSON.parse(layoutJson);
		const files = (formData.getAll('media') as File[]).filter((file) => file && file.size > 0);

		const job = enqueueAsyncPostUpdate({
			postId,
			authorId: session.user.id,
			caption,
			explicitTags,
			visibility: rawVisibility,
			groupId: rawGroupId,
			layout,
			files,
			iconSetId: rawIconSetId,
			emojiSetId: rawEmojiSetId
		});

		return json({ success: true, jobId: job.id }, { status: 202 });
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Erreur lors du lancement de la mise à jour.';
		return json({ success: false, message }, { status: 400 });
	}
};
