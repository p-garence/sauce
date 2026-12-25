import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PersistedComposerSnapshot } from '../utils/composerIndexedDb.ts';

const { mockLoadSnapshot, mockSaveSnapshot, mockClearSnapshot } = vi.hoisted(() => ({
	mockLoadSnapshot: vi.fn(),
	mockSaveSnapshot: vi.fn(),
	mockClearSnapshot: vi.fn()
}));

vi.mock('$app/environment', () => ({
	browser: false
}));

vi.mock('../utils/composerIndexedDb.ts', () => ({
	loadComposerSnapshot: (...args: unknown[]) => mockLoadSnapshot(...args),
	saveComposerSnapshot: (...args: unknown[]) => mockSaveSnapshot(...args),
	clearComposerSnapshot: (...args: unknown[]) => mockClearSnapshot(...args)
}));

import { PublishComposerState } from './publishComposerState.svelte.ts';

describe('PublishComposerState (store + IndexedDB)', () => {
	beforeEach(() => {
		mockLoadSnapshot.mockReset();
		mockSaveSnapshot.mockReset();
		mockClearSnapshot.mockReset();
	});

	it('restaure un snapshot IndexedDB lors de initForUser (survie au F5)', async () => {
		const snapshot: PersistedComposerSnapshot = {
			userId: 'user-1',
			activeDraftId: 'draft-123',
			caption: 'Ma légende restaurée',
			visibility: 'followers',
			groupId: null,
			customTags: ['cuisine'],
			removedTags: [],
			attachedIconSetId: null,
			attachedEmojiSetId: null,
			currentIndex: 1,
			items: [
				{ id: '1', type: 'text', text: 'Slide 1', serverUrl: '', file: null, align: 'center' },
				{ id: '2', type: 'image', text: '', serverUrl: '/media/photo.webp', file: null }
			],
			updatedAt: Date.now()
		};
		mockLoadSnapshot.mockResolvedValue(snapshot);

		const store = new PublishComposerState();
		await store.initForUser('user-1', 'public');

		expect(store.activeDraftId).toBe('draft-123');
		expect(store.caption).toBe('Ma légende restaurée');
		expect(store.visibility).toBe('followers');
		expect(store.items).toHaveLength(2);
		expect(store.items[1].url).toBe('/media/photo.webp');
		expect(store.currentIndex).toBe(1);
		expect(store.hasContent).toBe(true);
	});

	it('ne ré-écrase pas la mémoire lors de navigations successives pour le même utilisateur', async () => {
		mockLoadSnapshot.mockResolvedValue(null);

		const store = new PublishComposerState();
		await store.initForUser('user-1', 'public');
		store.caption = 'Texte en cours';

		await store.initForUser('user-1', 'public');
		expect(mockLoadSnapshot).toHaveBeenCalledTimes(1);
		expect(store.caption).toBe('Texte en cours');
	});

	it('construit un payload hybride (texte + nouveau File + existing_media serveur)', async () => {
		mockLoadSnapshot.mockResolvedValue(null);
		const store = new PublishComposerState();
		await store.initForUser('user-1', 'public');

		const localFile = new File(['abc'], 'new.webp', { type: 'image/webp' });
		store.items = [
			{ id: 's1', type: 'text', text: 'Intro', url: '', file: null, align: 'left' },
			{ id: 's2', type: 'image', text: '', url: 'blob:local-1', file: localFile },
			{
				id: 's3',
				type: 'video',
				text: '',
				url: '/media/existing.mp4',
				poster: '/media/existing_poster.webp',
				file: null
			}
		];

		const { layout, files } = store.buildFormPayload();
		expect(files).toHaveLength(1);
		expect(files[0]).toBe(localFile);
		expect(layout).toEqual([
			{ type: 'text', text: 'Intro', align: 'left' },
			{ type: 'media' },
			{
				type: 'existing_media',
				url: '/media/existing.mp4',
				mediaType: 'video',
				poster: '/media/existing_poster.webp'
			}
		]);
	});

	it('charge un brouillon serveur puis remet tout à zéro sur reset()', async () => {
		mockLoadSnapshot.mockResolvedValue(null);
		const store = new PublishComposerState();
		await store.initForUser('user-1', 'public');

		store.loadFromServerDraft({
			id: 'draft-42',
			caption: 'Brouillon serveur',
			items: [{ type: 'image', content: '/media/img.webp' }],
			customTags: ['tag1'],
			removedTags: [],
			visibility: 'private',
			groupId: null,
			attachedPackId: null,
			createdAt: '2026-12-05T10:00:00Z',
			updatedAt: '2026-12-05T10:00:00Z'
		});

		expect(store.activeDraftId).toBe('draft-42');
		expect(store.items[0].url).toBe('/media/img.webp');
		expect(mockSaveSnapshot).toHaveBeenCalled();

		store.reset('followers');
		expect(store.activeDraftId).toBeNull();
		expect(store.caption).toBe('');
		expect(store.visibility).toBe('followers');
		expect(store.hasContent).toBe(false);
		expect(mockClearSnapshot).toHaveBeenCalledWith('user-1');
	});
});
