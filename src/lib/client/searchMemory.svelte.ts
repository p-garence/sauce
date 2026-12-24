/**
 * @module client/searchMemory
 * @description Cache mémoire client des onglets de recherche (posts et utilisateurs) dans /explorer.
 */

import type { PostData, UserSearchResult } from '#lib/types/index.ts';

// Un dictionnaire qui stocke l'état de chaque composant de recherche par son "id"
type SearchCache = {
	query: string;
	results: (UserSearchResult | PostData)[];
	nextCursor: string | null;
	sortMode?: string;
};

export const searchMemory = $state<Record<string, SearchCache>>({});
