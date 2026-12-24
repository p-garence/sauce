/**
 * @module client/api
 * @description Client HTTP centralisé et typé pour les appels `/api/*` (posts, commentaires, relations, groupes, notifications, chat).
 */
import type { CommentData } from '#lib/types/index.ts';

async function apiFetch<T = unknown>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, {
		credentials: 'same-origin',
		...init
	});

	if (!res.ok) {
		let errorMsg = `Erreur HTTP ${res.status}`;
		try {
			const data = await res.json();
			if (data?.message) errorMsg = data.message;
			else if (data?.error) errorMsg = data.error;
		} catch {
			// ignore json parse error
		}
		throw new Error(errorMsg);
	}

	if (res.status === 204) {
		return undefined as T;
	}

	const contentType = res.headers.get('content-type');
	if (contentType && contentType.includes('application/json')) {
		return res.json() as Promise<T>;
	}
	throw new Error('Réponse serveur inattendue (JSON attendu).');
}

/**
 * Envoie une action `like` ou `unlike` sur une publication (locale ou fédérée).
 */
export async function apiToggleLike(postId: string, action: 'like' | 'unlike') {
	return apiFetch<{ success: boolean; materializedPostId?: string }>('/api/like', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ postId, action })
	});
}

/**
 * Masque ou démasque une publication pour l'utilisateur courant.
 */
export async function apiToggleHidePost(postId: string, action: 'hide' | 'unhide') {
	return apiFetch<{ success: boolean; materializedPostId?: string }>('/api/posts/hide', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ postId, action })
	});
}

/**
 * Enregistre en batch les identifiants des publications vues par l'utilisateur.
 */
export async function apiRecordPostViews(postIds: string[]) {
	if (postIds.length === 0) return;
	return apiFetch<{ success: boolean }>('/api/posts/view', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ postIds })
	});
}

/**
 * Publie un commentaire (ou une réponse si `parentId` est fourni) sur une publication.
 */
export async function apiPostComment(postId: string, content: string, parentId?: string | null) {
	return apiFetch('/api/comments', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ postId, content, parentId: parentId || null })
	});
}

/**
 * Ajoute ou retire un like sur un commentaire.
 */
export async function apiToggleCommentLike(commentId: string, action: 'like' | 'unlike') {
	return apiFetch<{ success: boolean }>('/api/comments/like', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ commentId, action })
	});
}

/**
 * Met à jour le texte d'un commentaire existant.
 */
export async function apiUpdateComment(commentId: string, content: string) {
	return apiFetch<{ success: boolean; comment: CommentData }>(`/api/comments/${commentId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ content })
	});
}

/**
 * Supprime un commentaire existant.
 */
export async function apiDeleteComment(commentId: string) {
	return apiFetch<{
		success: boolean;
		deletedCount: number;
		parentId?: string | null;
		softDeleted?: boolean;
	}>(`/api/comments/${commentId}`, {
		method: 'DELETE'
	});
}

/**
 * Bascule l'abonnement (ou la demande d'abonnement) envers un utilisateur cible.
 */
export async function apiToggleFollow(targetUserId: string) {
	return apiFetch<{ status: 'following' | 'pending' | 'none' }>('/api/follow', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ targetUserId })
	});
}

/**
 * Accepte ou refuse une demande d'abonnement entrante.
 */
export async function apiManageFollowRequest(requesterId: string, action: 'accept' | 'reject') {
	return apiFetch<{ success: boolean }>('/api/follow/manage', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ requesterId, action })
	});
}

/**
 * Bloque ou débloque un utilisateur.
 */
export async function apiBlockUser(targetUserId: string, block: boolean) {
	return apiFetch<{ success: boolean }>('/api/users/block', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ targetUserId, block })
	});
}

/**
 * Récupère les identifiants des groupes d'audience contenant l'utilisateur cible.
 */
export async function apiGetGroupMemberships(targetId: string): Promise<string[]> {
	return apiFetch<string[]>(`/api/groups/members?targetId=${encodeURIComponent(targetId)}`);
}

/**
 * Ajoute un utilisateur à un groupe d'audience personnalisé.
 */
export async function apiAddGroupMember(targetId: string, groupId: string) {
	return apiFetch<{ success: boolean }>('/api/groups/members', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ targetId, groupId })
	});
}

/**
 * Retire un utilisateur d'un groupe d'audience personnalisé.
 */
export async function apiRemoveGroupMember(targetId: string, groupId: string) {
	return apiFetch<{ success: boolean }>('/api/groups/members', {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ targetId, groupId })
	});
}

/**
 * Marque toutes les notifications de l'utilisateur courant comme lues.
 */
export async function apiMarkNotificationsRead() {
	return apiFetch<{ success: boolean }>('/api/notifications/read', { method: 'POST' });
}

/**
 * Supprime toutes les notifications de l'utilisateur courant.
 */
export async function apiClearNotifications() {
	return apiFetch<{ success: boolean }>('/api/notifications/clear', { method: 'POST' });
}

/**
 * Enregistre le flux personnalisé actif de l'utilisateur.
 */
export async function apiSetActiveFeed(feedId: string) {
	return apiFetch<{ success: boolean }>('/api/set-active-feed', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ feedId })
	});
}

/**
 * Modifie le contenu texte d'un message de conversation.
 */
export async function apiUpdateChatMessage(messageId: string, content: string) {
	return apiFetch<{ success: boolean; message: import('#lib/types/index.ts').ChatMessage }>(
		`/api/chat/messages/${messageId}`,
		{
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ content })
		}
	);
}

/**
 * Supprime un message de conversation.
 */
export async function apiDeleteChatMessage(messageId: string) {
	return apiFetch<{ success: boolean; message?: import('#lib/types/index.ts').ChatMessage }>(
		`/api/chat/messages/${messageId}`,
		{
			method: 'DELETE'
		}
	);
}

/**
 * Ajoute ou retire une réaction emoji sur un message de conversation.
 */
export async function apiToggleChatMessageReaction(
	messageId: string,
	emoji: import('#lib/types/index.ts').EmojiItem
) {
	return apiFetch<{
		success: boolean;
		messageId: string;
		chatId: string;
		reactions: import('#lib/types/index.ts').MessageReactionGroup[];
	}>('/api/chat/reactions', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ messageId, emoji })
	});
}
