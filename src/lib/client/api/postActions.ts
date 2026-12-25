/**
 * @module client/postActions
 * @description Actions optimistes partagées sur les publications côté client (masquage/démasquage).
 */

import { globalPostState } from '../stores/postState.svelte.ts';
import type { PostData } from '#lib/types/index.ts';
import { apiToggleHidePost } from './api.ts';
import { applyMaterializedPostId } from './federation.ts';

/**
 * Masque ou démasque une publication de manière optimiste, synchronise l'état global et appelle l'API.
 */
export async function togglePostHide(post: PostData, hide: boolean) {
	// 1. Mise à jour de l'objet local
	post.isHidden = hide;

	// 2. Mise à jour de l'état GLOBAL (synchronise le Flux, la Grille, etc.)
	globalPostState.hiddenStatus.set(post.id, hide);

	// Pour les posts RSS (éphémères sans persistance DB), on gère uniquement l'état local
	if (post.id.startsWith('rss-')) {
		return;
	}

	try {
		const res = await apiToggleHidePost(post.id, hide ? 'hide' : 'unhide');
		applyMaterializedPostId(post, res?.materializedPostId);
	} catch (error) {
		// En cas d'erreur, on annule partout
		post.isHidden = !hide;
		globalPostState.hiddenStatus.set(post.id, !hide);
		console.error('Erreur togglePostHide:', error);
	}
}
