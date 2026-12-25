import { describe, it, expect, vi } from 'vitest';

vi.mock('$app/paths', () => ({
	resolve: (p: string) => p
}));

import { shouldUseBackgroundPublish } from './backgroundPublish.svelte.ts';

describe('shouldUseBackgroundPublish', () => {
	it('retourne false pour un post texte ou de petites images (< 5 Mo)', () => {
		const smallImg = new File([new Uint8Array(1024)], 'small.jpg', { type: 'image/jpeg' });
		expect(
			shouldUseBackgroundPublish([
				{ id: '1', type: 'text', text: 'Bonjour', url: '', file: null },
				{ id: '2', type: 'image', text: '', url: 'blob:1', file: smallImg }
			])
		).toBe(false);
	});

	it('retourne true dès qu’une vidéo locale est présente', () => {
		const tinyVideo = new File([new Uint8Array(512)], 'clip.mp4', { type: 'video/mp4' });
		expect(
			shouldUseBackgroundPublish([
				{ id: '1', type: 'video', text: '', url: 'blob:v1', file: tinyVideo }
			])
		).toBe(true);
	});

	it('retourne true si le total des fichiers dépasse 5 Mo', () => {
		const bigImg = new File([new Uint8Array(6 * 1024 * 1024)], 'big.png', { type: 'image/png' });
		expect(
			shouldUseBackgroundPublish([
				{ id: '1', type: 'image', text: '', url: 'blob:big', file: bigImg }
			])
		).toBe(true);
	});

	it('retourne false pour une vidéo déjà hébergée sur le serveur (brouillon sans nouveau File)', () => {
		expect(
			shouldUseBackgroundPublish([
				{ id: '1', type: 'video', text: '', url: '/media/already-uploaded.mp4', file: null }
			])
		).toBe(false);
	});
});
