import { fail, error, redirect } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import { getTagsForPosts, getTrendingTags } from '#lib/server/tags.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { listUserOwnedAssetPacks } from '#lib/server/assetPacks/index.ts';
import type { PageServerLoad, Actions } from './$types';
import type { CarouselItem } from '#lib/types/index.ts';
import { isValidUuid, parseTagsInput } from '#lib/utils/validation.ts';
import { getPostForEditing, updatePublishedPost } from '#lib/server/posts/index.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	if (!isValidUuid(params.id)) {
		throw error(404, 'Post introuvable');
	}

	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const [post, userOwnedAssetPacks] = await Promise.all([
		getPostForEditing(params.id),
		listUserOwnedAssetPacks(sessionUser.id).catch(() => [])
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
			attachedPackId: post.attachedPackId ?? null,
			attachedPack: post.attachedPack ?? null,
			tags: tagsMap[post.id] || []
		},
		trendingTags,
		userOwnedAssetPacks,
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
		const rawAttachedPackId = (formData.get('attachedPackId') as string)?.trim() || null;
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
				attachedPackId: rawAttachedPackId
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
