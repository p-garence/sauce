import { fail, redirect, isRedirect } from '@sveltejs/kit';
import { requireSession } from '$lib/server/auth';
import { publishPost } from '$lib/server/posts';
import { listUserDrafts } from '$lib/server/drafts';
import type { PostVisibility, PublishLayoutItem } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { getTrendingTags } from '$lib/server/tags';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { getOwnedAssetPackById, listUserOwnedAssetPacks } from '$lib/server/assetPacks';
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

	const initialPackId = url.searchParams.get('packId');

	const [initialPack, userOwnedAssetPacks, initialDrafts] = await Promise.all([
		initialPackId ? getOwnedAssetPackById(initialPackId, sessionUser.id).catch(() => null) : null,
		listUserOwnedAssetPacks(sessionUser.id).catch(() => []),
		listUserDrafts(sessionUser.id).catch(() => [])
	]);

	return {
		sessionUser,
		trendingTags,
		initialPack,
		userOwnedAssetPacks,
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

			const attachedPackId = (formData.get('attachedPackId') as string)?.trim() || null;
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
				attachedPackId,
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
