import { fail, error, redirect } from '@sveltejs/kit';
import { requireSession } from '$lib/server/auth';
import { getTagsForPosts, getTrendingTags } from '$lib/server/tags';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { getUserOwnedIconSets } from '$lib/server/icons';
import { getUserOwnedEmojiSets } from '$lib/server/emojis';
import type { PageServerLoad, Actions } from './$types';
import type { CarouselItem } from '$lib/types';
import { isValidUuid, parseTagsInput } from '$lib/utils/validation';
import { getPostForEditing, updatePublishedPost } from '$lib/server/posts';

export const load: PageServerLoad = async ({ params, parent }) => {
	if (!isValidUuid(params.id)) {
		throw error(404, 'Post introuvable');
	}

	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const [post, userOwnedIconSets, userOwnedEmojiSets] = await Promise.all([
		getPostForEditing(params.id),
		getUserOwnedIconSets(sessionUser.id),
		getUserOwnedEmojiSets(sessionUser.id)
	]);

	if (!post) throw error(404, 'Post introuvable');
	if (post.authorId !== sessionUser.id || post.sourceDomain) throw error(403, 'Accès refusé');

	const tagsMap = await getTagsForPosts([post.id]);
	const settings = await getInstanceSettings();
	const trendingTags = await getTrendingTags(
		settings.performanceSettings.trendingTagsLimit,
		7,
		sessionUser.id
	);

	return {
		post: {
			id: post.id,
			content: post.content || '',
			postType: post.postType,
			mediaUrls: (post.mediaUrls as CarouselItem[] | null) || [],
			visibility: post.visibility,
			groupId: post.groupId,
			iconSetId: post.iconSetId,
			emojiSetId: post.emojiSetId,
			iconSet: post.iconSet,
			emojiSet: post.emojiSet,
			tags: tagsMap[post.id] || []
		},
		trendingTags,
		userOwnedIconSets,
		userOwnedEmojiSets,
		instanceSettings: settings
	};
};

export const actions: Actions = {
	default: async ({ request, params }) => {
		const postId = params.id;
		if (!isValidUuid(postId)) {
			return fail(404, { message: 'Post introuvable' });
		}

		const session = await requireSession(request);
		const formData = await request.formData();

		const caption = (formData.get('caption') as string)?.trim() || null;
		const explicitTags = parseTagsInput(formData.get('tags'));
		const rawIconSetId = (formData.get('iconSetId') as string)?.trim() || null;
		const rawEmojiSetId = (formData.get('emojiSetId') as string)?.trim() || null;
		const rawVisibility = formData.get('visibility') as string;
		const rawGroupId = (formData.get('groupId') as string)?.trim() || null;

		const layoutJson = formData.get('layout') as string;
		let layout = [];
		if (layoutJson) {
			try {
				layout = JSON.parse(layoutJson);
			} catch {
				return fail(400, { message: 'Données invalides.' });
			}
		}

		const files = formData.getAll('media') as File[];

		try {
			await updatePublishedPost({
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

			return { success: true };
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.';
			if (message.includes('Quota')) {
				return fail(413, { message });
			}
			if (message.includes('non autorisé') || message.includes('introuvable')) {
				return fail(403, { message });
			}
			return fail(400, { message });
		}
	}
};
