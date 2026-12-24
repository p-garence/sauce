/**
 * @module routes/(app)/post/remote/+page.server
 * @description Point d'arrivée de « Voir sur mon instance » (`/post/remote?domain=...&id=...` ou `?url=...`) :
 * redirige vers `/login?redirectTo=...` si non connecté, sinon matérialise à la volée le post distant
 * et redirige vers `/post/<localPostId>` au sein de l'application.
 */

import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	materializeRemotePublicPost,
	normalizeInstanceDomain
} from '#lib/server/federation/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';

function extractRemoteTarget(url: URL): { domain: string; remotePostId: string } | null {
	const rawDomain = url.searchParams.get('domain')?.trim() || '';
	const rawId = url.searchParams.get('id')?.trim() || '';

	if (rawDomain && rawId && isValidUuid(rawId)) {
		try {
			return { domain: normalizeInstanceDomain(rawDomain), remotePostId: rawId };
		} catch {
			return null;
		}
	}

	const rawRemoteUrl = url.searchParams.get('url')?.trim() || '';
	if (rawRemoteUrl) {
		try {
			const parsed = new URL(rawRemoteUrl);
			const match = parsed.pathname.match(/\/post\/([0-9a-fA-F-]{36})\/?$/);
			if (match && isValidUuid(match[1])) {
				return {
					domain: normalizeInstanceDomain(parsed.host),
					remotePostId: match[1]
				};
			}
		} catch {
			return null;
		}
	}

	return null;
}

export const load: PageServerLoad = async ({ url, parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) {
		const redirectTo = `${url.pathname}${url.search}`;
		throw redirect(302, `/login?redirectTo=${encodeURIComponent(redirectTo)}`);
	}

	const target = extractRemoteTarget(url);
	if (!target) {
		throw error(400, 'Lien de publication distante invalide.');
	}

	const localPostId = await materializeRemotePublicPost({
		domain: target.domain,
		remotePostId: target.remotePostId,
		fallbackOrigin: url.origin,
		forceRefresh: true
	});

	if (!localPostId) {
		throw error(
			404,
			'Publication distante introuvable, privée, ou fédération désactivée sur l’une des instances.'
		);
	}

	throw redirect(302, `/post/${localPostId}`);
};
