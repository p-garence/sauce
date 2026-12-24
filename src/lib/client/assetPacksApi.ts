/**
 * @module client/assetPacksApi
 * @description Client HTTP typé pour l'API unifiée des Asset Packs (bibliothèque utilisateur et administration).
 */

import type {
	AssetPackKind,
	AssetPackLibraryResponse,
	AssetPackPayload,
	AssetPackSummary
} from '#lib/assets/types.ts';

/** Corps de création ou de mise à jour d'un pack. */
export interface AssetPackWriteBody<K extends AssetPackKind = AssetPackKind> {
	name: string;
	description?: string | null;
	payload: AssetPackPayload<K>;
}

/**
 * Exécute une requête JSON et lève une erreur portant le message serveur si le statut n'est pas 2xx.
 */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, {
		...init,
		headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error((data as { error?: string }).error || 'Erreur lors de la requête.');
	}
	return data as T;
}

/** Récupère la bibliothèque de l'utilisateur courant pour un type de pack. */
export function fetchPackLibrary<K extends AssetPackKind>(kind: K) {
	return request<AssetPackLibraryResponse<K>>(`/api/asset-packs/${kind}`);
}

/** Crée un pack. */
export function createPack<K extends AssetPackKind>(kind: K, body: AssetPackWriteBody<K>) {
	return request<AssetPackSummary<K>>(`/api/asset-packs/${kind}`, {
		method: 'POST',
		body: JSON.stringify(body)
	});
}

/** Met à jour un pack appartenant à l'utilisateur. */
export function updatePack<K extends AssetPackKind>(
	kind: K,
	id: string,
	body: Partial<AssetPackWriteBody<K>>
) {
	return request<AssetPackSummary<K>>(`/api/asset-packs/${kind}/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(body)
	});
}

/** Supprime un pack appartenant à l'utilisateur. */
export function deletePack(kind: AssetPackKind, id: string) {
	return request<{ success: boolean }>(`/api/asset-packs/${kind}/${id}`, { method: 'DELETE' });
}

/** Active ou désactive un pack. */
export function setPackActive(kind: AssetPackKind, id: string, activate: boolean) {
	return request<{ isActive: boolean; activeIds: string[] }>(
		`/api/asset-packs/${kind}/${id}/activate`,
		{ method: 'POST', body: JSON.stringify({ activate }) }
	);
}

/** Ajoute ou retire un pack de la bibliothèque. */
export function toggleSavePack(kind: AssetPackKind, id: string) {
	return request<{ isSaved: boolean }>(`/api/asset-packs/${kind}/${id}/save`, { method: 'POST' });
}

/** Aime ou n'aime plus un pack. */
export function toggleLikePack(kind: AssetPackKind, id: string) {
	return request<{ isLiked: boolean; likesCount: number }>(`/api/asset-packs/${kind}/${id}/like`, {
		method: 'POST'
	});
}

/** Active ou désactive un pack par défaut de l'instance pour l'utilisateur courant. */
export function toggleDefaultPack(kind: AssetPackKind, id: string) {
	return request<{ isDisabled: boolean }>(`/api/asset-packs/${kind}/${id}/toggle-default-active`, {
		method: 'POST'
	});
}

/** Liste les packs disponibles pour l'administration. */
export function adminFetchPacks<K extends AssetPackKind>(kind: K) {
	return request<{ kind: K; packs: AssetPackSummary<K>[] }>(`/api/admin/asset-packs/${kind}`);
}

/** Définit la liste des packs par défaut de l'instance. */
export function adminSetDefaults(kind: AssetPackKind, packIds: string[]) {
	return request<{ success: boolean }>(`/api/admin/asset-packs/${kind}`, {
		method: 'POST',
		body: JSON.stringify({ action: 'setDefaults', packIds })
	});
}

/** Pousse une fois un pack dans la bibliothèque de tous les utilisateurs existants. */
export function adminPushPack(kind: AssetPackKind, packId: string) {
	return request<{ success: boolean; pushedCount: number }>(`/api/admin/asset-packs/${kind}`, {
		method: 'POST',
		body: JSON.stringify({ action: 'pushToExistingUsers', packId })
	});
}
