import { fail, redirect, isRedirect } from '@sveltejs/kit';
import { requireSession } from '$lib/server/auth';
import { publishPost } from '$lib/server/posts';
import { listUserDrafts } from '$lib/server/drafts';
import type { PostVisibility, PublishLayoutItem } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { getTrendingTags } from '$lib/server/tags';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { getOwnedIconSetById, getUserOwnedIconSets } from '$lib/server/icons';
import { getOwnedEmojiSetById, getUserOwnedEmojiSets } from '$lib/server/emojis';
import { parseTagsInput } from '$lib/utils/validation';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');
	const settings = await getInstanceSettings();
	const trendingTags = await getTrendingTags(
		settings.performanceSettings.trendingTagsLimit,
		7,
		sessionUser.id
	);

	const initialIconSetId = url.searchParams.get('iconSetId');
	const initialEmojiSetId = url.searchParams.get('emojiSetId');

	const [initialIconSet, initialEmojiSet, userOwnedIconSets, userOwnedEmojiSets, initialDrafts] =
		await Promise.all([
			initialIconSetId ? getOwnedIconSetById(initialIconSetId, sessionUser.id) : null,
			initialEmojiSetId ? getOwnedEmojiSetById(initialEmojiSetId, sessionUser.id) : null,
			getUserOwnedIconSets(sessionUser.id),
			getUserOwnedEmojiSets(sessionUser.id),
			listUserDrafts(sessionUser.id).catch(() => [])
		]);

	return {
		sessionUser,
		trendingTags,
		initialIconSet,
		initialEmojiSet,
		userOwnedIconSets,
		userOwnedEmojiSets,
		initialDrafts
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		const session = await requireSession(request);

		try {
			const formData = await request.formData();

			const caption = (formData.get('caption') as string)?.trim() || null;
			const explicitTags = parseTagsInput(formData.get('tags'));
			const visibility = formData.get('visibility') as PostVisibility;
			const groupId = (formData.get('groupId') as string)?.trim() || null;

			const iconSetId = (formData.get('iconSetId') as string)?.trim() || null;
			const emojiSetId = (formData.get('emojiSetId') as string)?.trim() || null;
			const draftId = (formData.get('draftId') as string)?.trim() || null;

			const layoutJson = formData.get('layout') as string;
			const layout = JSON.parse(layoutJson || '[]') as PublishLayoutItem[];
			const files = formData.getAll('media') as File[];

			await publishPost({
				authorId: session.user.id,
				caption,
				explicitTags,
				visibility,
				groupId,
				layout,
				files,
				iconSetId,
				emojiSetId,
				draftId
			});
		} catch (error) {
			if (isRedirect(error)) throw error;
			const message = (error as Error)?.message || 'Erreur lors de la publication.';
			return fail(400, { success: false, message });
		}

		throw redirect(303, '/flux');
	}
};
