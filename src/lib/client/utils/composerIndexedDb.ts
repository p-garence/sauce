/**
 * @module client/composerIndexedDb
 * @description Persistance locale IndexedDB du post en cours de rédaction (survie au F5),
 * clé par identifiant utilisateur, avec stockage natif des objets File/Blob.
 */

import { browser } from '$app/env';
import type { PostVisibility, VideoCropRect, VideoTrimRange } from '#lib/types/index.ts';

const DB_NAME = 'sauce_social_composer';
const DB_VERSION = 1;
const STORE_NAME = 'composer_state';

export interface PersistedComposerItem {
	id: string;
	type: 'text' | 'image' | 'video';
	text: string;
	/** Uniquement une URL serveur persistante (/media/...), jamais une blob: URL éphémère */
	serverUrl: string;
	poster?: string;
	file: File | null;
	align?: 'left' | 'center' | 'right';
	videoCrop?: VideoCropRect | null;
	videoTrim?: VideoTrimRange | null;
	videoMuted?: boolean;
}

export interface PersistedComposerSnapshot {
	userId: string;
	activeDraftId: string | null;
	caption: string;
	visibility: PostVisibility;
	groupId: string | null;
	customTags: string[];
	removedTags: string[];
	attachedIconSetId: string | null;
	attachedEmojiSetId: string | null;
	currentIndex: number;
	items: PersistedComposerItem[];
	updatedAt: number;
}

function getStorageKey(userId: string): string {
	return `composer_draft_${userId}`;
}

function openComposerDb(): Promise<IDBDatabase | null> {
	if (!browser || typeof indexedDB === 'undefined') {
		return Promise.resolve(null);
	}

	return new Promise((resolve) => {
		try {
			const req = indexedDB.open(DB_NAME, DB_VERSION);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					db.createObjectStore(STORE_NAME);
				}
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

/**
 * Charge le snapshot du post en cours pour un utilisateur donné depuis IndexedDB.
 */
export async function loadComposerSnapshot(
	userId: string
): Promise<PersistedComposerSnapshot | null> {
	const db = await openComposerDb();
	if (!db) return null;

	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readonly');
			const store = tx.objectStore(STORE_NAME);
			const req = store.get(getStorageKey(userId));
			req.onsuccess = () => {
				const result = req.result as PersistedComposerSnapshot | undefined;
				resolve(result && result.userId === userId ? result : null);
			};
			req.onerror = () => resolve(null);
			tx.oncomplete = () => db.close();
			tx.onerror = () => db.close();
		} catch {
			db.close();
			resolve(null);
		}
	});
}

/**
 * Sauvegarde le snapshot du post en cours dans IndexedDB (fail-safe si stockage bloqué).
 */
export async function saveComposerSnapshot(snapshot: PersistedComposerSnapshot): Promise<void> {
	const db = await openComposerDb();
	if (!db) return;

	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			store.put(snapshot, getStorageKey(snapshot.userId));
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}

/**
 * Supprime le snapshot IndexedDB du post en cours pour un utilisateur donné.
 */
export async function clearComposerSnapshot(userId: string): Promise<void> {
	const db = await openComposerDb();
	if (!db) return;

	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			store.delete(getStorageKey(userId));
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}
