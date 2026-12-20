/**
 * @module client/publishComposerState
 * @description Store Svelte 5 conservant l'état du post en cours de rédaction entre les navigations,
 * synchronisé automatiquement avec IndexedDB pour survivre aux rafraîchissements (F5).
 */

import { browser } from '$app/environment';
import { generateId } from '$lib/utils/id';
import type {
	EditorCarouselItem,
	PostDraftDetail,
	PostVisibility,
	PublishLayoutItem
} from '$lib/types';
import {
	loadComposerSnapshot,
	saveComposerSnapshot,
	clearComposerSnapshot,
	type PersistedComposerItem
} from './composerIndexedDb';

function createEmptyTextItem(align: 'left' | 'center' | 'right' = 'left'): EditorCarouselItem {
	return {
		id: generateId(),
		type: 'text',
		text: '',
		url: '',
		file: null,
		align
	};
}

function safeRevokeBlobUrl(url: string | undefined | null): void {
	if (!browser || !url || !url.startsWith('blob:')) return;
	try {
		URL.revokeObjectURL(url);
	} catch {
		// Ignorer si déjà révoquée
	}
}

export class PublishComposerState {
	initializedForUserId = $state<string | null>(null);
	isHydrating = $state(false);

	activeDraftId = $state<string | null>(null);
	items = $state<EditorCarouselItem[]>([createEmptyTextItem('left')]);
	currentIndex = $state(0);
	caption = $state('');
	visibility = $state<PostVisibility>('public');
	groupId = $state<string | null>(null);
	customTags = $state<string[]>([]);
	removedTags = $state<string[]>([]);
	attachedIconSetId = $state<string | null>(null);
	attachedEmojiSetId = $state<string | null>(null);

	private persistTimer: ReturnType<typeof setTimeout> | null = null;

	get hasContent(): boolean {
		return (
			Boolean(this.caption.trim()) ||
			Boolean(this.attachedIconSetId) ||
			Boolean(this.attachedEmojiSetId) ||
			this.items.some((item) => item.type !== 'text' || item.text.trim().length > 0)
		);
	}

	/**
	 * Initialise ou restaure le store pour l'utilisateur connecté.
	 * Si déjà initialisé pour le même utilisateur, conserve l'état en mémoire (navigation SPA).
	 * Si nouvel utilisateur ou après un F5, restaure depuis IndexedDB.
	 */
	async initForUser(userId: string, defaultVisibility: PostVisibility): Promise<void> {
		if (this.initializedForUserId === userId) {
			return;
		}

		// Changement d'utilisateur : nettoyer proprement l'état précédent en mémoire
		if (this.initializedForUserId && this.initializedForUserId !== userId) {
			this.revokeAllBlobUrls();
			this.resetLocalFields(defaultVisibility);
		} else {
			this.visibility = defaultVisibility;
		}

		this.initializedForUserId = userId;
		this.isHydrating = true;

		try {
			const snapshot = await loadComposerSnapshot(userId);
			// Vérifier que l'utilisateur n'a pas changé pendant la lecture asynchrone
			if (!snapshot || this.initializedForUserId !== userId) {
				return;
			}

			const restoredItems: EditorCarouselItem[] = await Promise.all(
				snapshot.items.map(async (item) => {
					let restoredFile = item.file || null;
					let url = item.serverUrl || '';
					if (restoredFile && browser) {
						if (item.type === 'video' || restoredFile.type.startsWith('video/')) {
							try {
								const buffer = await restoredFile.arrayBuffer();
								restoredFile = new File([buffer], restoredFile.name || 'video.mp4', {
									type: restoredFile.type || 'video/mp4',
									lastModified: restoredFile.lastModified
								});
							} catch {
								// Garder le File d'origine en repli
							}
						}
						url = URL.createObjectURL(restoredFile);
					}
					return {
						id: item.id || generateId(),
						type: item.type,
						text: item.text || '',
						url,
						poster: item.poster,
						file: restoredFile,
						align: item.align,
						videoCrop: item.videoCrop ?? null,
						videoTrim: item.videoTrim ?? null,
						videoMuted: Boolean(item.videoMuted)
					};
				})
			);

			this.activeDraftId = snapshot.activeDraftId || null;
			this.items = restoredItems.length > 0 ? restoredItems : [createEmptyTextItem('left')];
			this.currentIndex = Math.min(
				Math.max(0, snapshot.currentIndex || 0),
				Math.max(0, this.items.length - 1)
			);
			this.caption = snapshot.caption || '';
			this.visibility = snapshot.visibility || defaultVisibility;
			this.groupId = snapshot.groupId || null;
			this.customTags = Array.isArray(snapshot.customTags) ? [...snapshot.customTags] : [];
			this.removedTags = Array.isArray(snapshot.removedTags) ? [...snapshot.removedTags] : [];
			this.attachedIconSetId = snapshot.attachedIconSetId || null;
			this.attachedEmojiSetId = snapshot.attachedEmojiSetId || null;
		} finally {
			this.isHydrating = false;
		}
	}

	/**
	 * Planifie la persistance dans IndexedDB (debouncée par défaut à 300ms, ou immédiate).
	 */
	schedulePersist(immediate = false): void {
		if (!this.initializedForUserId || this.isHydrating) return;

		if (this.persistTimer) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
		}

		const run = () => {
			this.persistTimer = null;
			if (!this.initializedForUserId) return;

			if (!this.hasContent && !this.activeDraftId) {
				void clearComposerSnapshot(this.initializedForUserId);
				return;
			}

			const serializedItems: PersistedComposerItem[] = this.items.map((item) => ({
				id: item.id,
				type: item.type,
				text: item.text || '',
				serverUrl: item.url && !item.url.startsWith('blob:') ? item.url : '',
				poster: item.poster,
				file: item.file || null,
				align: item.align,
				videoCrop: item.videoCrop
					? {
							x: item.videoCrop.x,
							y: item.videoCrop.y,
							width: item.videoCrop.width,
							height: item.videoCrop.height
						}
					: null,
				videoTrim: item.videoTrim
					? {
							start: item.videoTrim.start,
							end: item.videoTrim.end
						}
					: null,
				videoMuted: Boolean(item.videoMuted)
			}));

			void saveComposerSnapshot({
				userId: this.initializedForUserId,
				activeDraftId: this.activeDraftId,
				caption: this.caption,
				visibility: this.visibility,
				groupId: this.groupId,
				customTags: [...this.customTags],
				removedTags: [...this.removedTags],
				attachedIconSetId: this.attachedIconSetId,
				attachedEmojiSetId: this.attachedEmojiSetId,
				currentIndex: this.currentIndex,
				items: serializedItems,
				updatedAt: Date.now()
			});
		};

		if (immediate) {
			run();
		} else {
			this.persistTimer = setTimeout(run, 300);
		}
	}

	/**
	 * Charge un brouillon serveur complet dans l'éditeur (et remplace le contenu local).
	 */
	loadFromServerDraft(draft: PostDraftDetail): void {
		this.revokeAllBlobUrls();

		const mappedItems: EditorCarouselItem[] = (draft.items || []).map((item) => ({
			id: generateId(),
			type: item.type === 'video' ? 'video' : item.type === 'image' ? 'image' : 'text',
			text: item.type === 'text' ? item.content || '' : '',
			url: item.type !== 'text' ? item.content || '' : '',
			poster: item.poster,
			file: null,
			align: item.align
		}));

		this.activeDraftId = draft.id;
		this.items = mappedItems.length > 0 ? mappedItems : [createEmptyTextItem('left')];
		this.currentIndex = 0;
		this.caption = draft.caption || '';
		this.visibility = draft.visibility || 'public';
		this.groupId = draft.groupId || null;
		this.customTags = [...(draft.customTags || [])];
		this.removedTags = [...(draft.removedTags || [])];
		this.attachedIconSetId = draft.attachedPackId || null;
		this.attachedEmojiSetId = draft.attachedPackId || null;

		this.schedulePersist(true);
	}

	/**
	 * Supprime une slide à l'index donné en révoquant sa blob: URL le cas échéant.
	 */
	removeItemAt(index: number): void {
		const target = this.items[index];
		if (!target) return;

		safeRevokeBlobUrl(target.url);

		const nextItems = [...this.items];
		nextItems.splice(index, 1);

		if (nextItems.length === 0) {
			this.items = [createEmptyTextItem('left')];
			this.currentIndex = 0;
		} else {
			this.items = nextItems;
			if (this.currentIndex >= nextItems.length) {
				this.currentIndex = nextItems.length - 1;
			}
		}

		this.schedulePersist(true);
	}

	/**
	 * Construit la charge utile `layout` + `files` compatible avec `/publier` et `/api/drafts`.
	 */
	buildFormPayload(): { layout: PublishLayoutItem[]; files: File[] } {
		const layout: PublishLayoutItem[] = [];
		const files: File[] = [];

		for (const item of this.items) {
			if (item.type === 'text') {
				if (item.text.trim() !== '') {
					layout.push({ type: 'text', text: item.text, align: item.align });
				}
			} else if (item.file) {
				layout.push({
					type: 'media',
					...(item.type === 'video' && item.videoCrop
						? {
								videoCrop: {
									x: item.videoCrop.x,
									y: item.videoCrop.y,
									width: item.videoCrop.width,
									height: item.videoCrop.height
								}
							}
						: {}),
					...(item.type === 'video' && item.videoTrim
						? {
								videoTrim: {
									start: item.videoTrim.start,
									end: item.videoTrim.end
								}
							}
						: {}),
					...(item.type === 'video' && item.videoMuted ? { videoMuted: true } : {})
				});
				files.push(item.file);
			} else if (item.url && item.url.startsWith('/media/')) {
				layout.push({
					type: 'existing_media',
					url: item.url,
					mediaType: item.type === 'video' ? 'video' : 'image',
					poster: item.poster
				});
			}
		}

		return { layout, files };
	}

	/**
	 * Réinitialise complètement le compositeur (mémoire + blob: URLs + IndexedDB).
	 */
	reset(defaultVisibility?: PostVisibility): void {
		if (this.persistTimer) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
		}

		this.revokeAllBlobUrls();
		this.resetLocalFields(defaultVisibility ?? this.visibility);

		if (this.initializedForUserId) {
			void clearComposerSnapshot(this.initializedForUserId);
		}
	}

	private revokeAllBlobUrls(): void {
		for (const item of this.items) {
			safeRevokeBlobUrl(item.url);
		}
	}

	private resetLocalFields(visibility: PostVisibility): void {
		this.activeDraftId = null;
		this.items = [createEmptyTextItem('left')];
		this.currentIndex = 0;
		this.caption = '';
		this.visibility = visibility;
		this.groupId = null;
		this.customTags = [];
		this.removedTags = [];
		this.attachedIconSetId = null;
		this.attachedEmojiSetId = null;
	}
}

export const publishComposer = new PublishComposerState();
