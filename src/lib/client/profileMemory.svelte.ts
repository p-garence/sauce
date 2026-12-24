/**
 * @module client/profileMemory
 * @description Cache mémoire LRU côté client pour les grilles de profils (publications et likes).
 */

import type { PostData } from '#lib/types/index.ts';

export type ProfileCacheData = {
	posts: PostData[];
	nextCursor: string | null;
	sortMode: string;
	timestamp: number;
};

// 8 entrées = 4 profils * 2 onglets (posts / likes)
const MAX_CACHE_ENTRIES = 8;

export const profileMemory = $state<Record<string, ProfileCacheData>>({});

/**
 * Enregistre l'état paginé d'un onglet de profil dans le cache LRU client.
 */
export function saveProfileState(
	username: string,
	tab: 'posts' | 'likes',
	posts: PostData[],
	nextCursor: string | null,
	sortMode: string
) {
	const key = `${username}_${tab}`;

	profileMemory[key] = {
		posts,
		nextCursor,
		sortMode,
		timestamp: Date.now()
	};

	// Nettoyage LRU (Supprime le plus ancien si on dépasse la limite)
	const keys = Object.keys(profileMemory);
	if (keys.length > MAX_CACHE_ENTRIES) {
		let oldestKey = keys[0];
		let oldestTime = profileMemory[oldestKey].timestamp;

		for (const k of keys) {
			if (profileMemory[k].timestamp < oldestTime) {
				oldestTime = profileMemory[k].timestamp;
				oldestKey = k;
			}
		}
		delete profileMemory[oldestKey];
	}
}

/**
 * Récupère l'état mis en cache d'un onglet de profil, ou `null` s'il est absent.
 */
export function getProfileState(username: string, tab: 'posts' | 'likes'): ProfileCacheData | null {
	const key = `${username}_${tab}`;
	return profileMemory[key] || null;
}

/**
 * Vide l'entrée de cache associée à un onglet de profil.
 */
export function clearProfileState(username: string, tab: 'posts' | 'likes') {
	const key = `${username}_${tab}`;

	if (profileMemory[username] && profileMemory[key]) {
		delete profileMemory[key];
	}
}
