import { error, redirect } from '@sveltejs/kit';
import { getPostById } from '#lib/server/posts/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import {
	isEphemeralFederatedPostId,
	resolveLocalOrFederatedPostId
} from '#lib/server/federation/index.ts';
import { markEntityNotificationsAsRead } from '#lib/server/notifications.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent, url }) => {
	const { sessionUser } = await parent();

	if (isEphemeralFederatedPostId(params.id)) {
		if (!sessionUser) {
			throw redirect(302, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);
		}
		const resolved = await resolveLocalOrFederatedPostId(params.id, {
			fallbackOrigin: url.origin,
			forceRefresh: true
		});
		if (!resolved?.materializedPostId) {
			throw error(404, 'Publication distante introuvable ou non publique.');
		}
		throw redirect(302, `/post/${resolved.materializedPostId}`);
	}

	if (!isValidUuid(params.id)) {
		throw error(404, "Post introuvable ou vous n'avez pas les droits pour le voir.");
	}

	const post = await getPostById(params.id, sessionUser?.id ?? null);

	if (!post) {
		throw error(404, "Post introuvable ou vous n'avez pas les droits pour le voir.");
	}

	if (sessionUser) {
		void markEntityNotificationsAsRead(sessionUser.id, params.id).catch((e) =>
			console.error('[PostRead] Erreur notifications lues:', e)
		);
	}

	return {
		post
	};
};
