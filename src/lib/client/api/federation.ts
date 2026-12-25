/**
 * @module client/federation
 * @description Utilitaires client dédiés aux publications fédérées éphémères (`fed:<domaine>:<uuid>`)
 * et à leur promotion transparente vers un identifiant local après matérialisation en BDD.
 */

import type { PostData } from '#lib/types/index.ts';
import { globalPostState } from '../stores/postState.svelte.ts';

const EPHEMERAL_FEDERATED_PREFIX = 'fed:';

/**
 * Indique si un identifiant de post correspond à un post distant éphémère non encore matérialisé en BDD locale.
 */
export function isEphemeralFederatedPost(postId?: string | null): boolean {
	return Boolean(postId && postId.startsWith(EPHEMERAL_FEDERATED_PREFIX));
}

/**
 * Applique l'identifiant local fraîchement matérialisé sur un objet `PostData`
 * lorsqu'une action API (like, masquage, commentaires) vient de persister un post fédéré éphémère.
 */
export function applyMaterializedPostId(
	post: PostData,
	materializedPostId?: string | null
): boolean {
	if (!materializedPostId || materializedPostId === post.id) {
		return false;
	}

	const previousId = post.id;
	post.id = materializedPostId;

	if (globalPostState.hiddenStatus.has(previousId)) {
		const isHidden = globalPostState.hiddenStatus.get(previousId) ?? false;
		globalPostState.hiddenStatus.set(materializedPostId, isHidden);
	}

	return true;
}

/**
 * Matérialise à la volée un post fédéré éphémère via `/api/federation/materialize`
 * et met à jour `post.id` en place si la matérialisation réussit.
 */
export async function materializeFederatedPost(post: PostData): Promise<string> {
	if (!isEphemeralFederatedPost(post.id)) {
		return post.id;
	}

	try {
		const res = await fetch('/api/federation/materialize', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ postId: post.id })
		});
		if (res.ok) {
			const data = (await res.json()) as { localPostId?: string };
			if (data.localPostId) {
				applyMaterializedPostId(post, data.localPostId);
				return data.localPostId;
			}
		}
	} catch {
		// Repli : les endpoints /api/like, /api/comments et /api/posts/hide acceptent aussi fed:...
	}

	return post.id;
}
