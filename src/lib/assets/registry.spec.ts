import { describe, it, expect } from 'vitest';
import { getAssetPackConfig, isAssetPackKind } from './registry';

describe('Asset Packs Registry', () => {
	it('reconnaît les types valides et rejette les autres', () => {
		expect(isAssetPackKind('icon')).toBe(true);
		expect(isAssetPackKind('emoji')).toBe(true);
		expect(isAssetPackKind('font')).toBe(true);
		expect(isAssetPackKind('filter')).toBe(true);
		expect(isAssetPackKind('unknown')).toBe(false);
		expect(isAssetPackKind(null)).toBe(false);
	});

	it('valide, compte, extrait et réécrit un pack icon', () => {
		const cfg = getAssetPackConfig('icon');
		expect(cfg.activationMode).toBe('single');

		const validated = cfg.validatePayload({
			icons: {
				'nav.home': '/media/home.svg',
				'invalid key!': '/media/bad.svg',
				'nav.badurl': 'javascript:alert(1)'
			},
			fallback: 'original'
		});
		expect(validated).toEqual({
			icons: { 'nav.home': '/media/home.svg' },
			fallback: 'original'
		});
		expect(cfg.countItems(validated)).toBe(1);
		expect(cfg.extractMediaUrls(validated)).toEqual(['/media/home.svg']);

		const proxied = cfg.rewriteMediaUrls(validated, (u) => `/api/federation/media?path=${u}`);
		expect(proxied.icons['nav.home']).toBe('/api/federation/media?path=/media/home.svg');
	});

	it('valide et déduplique un pack emoji', () => {
		const cfg = getAssetPackConfig('emoji');
		expect(cfg.activationMode).toBe('multi');

		const validated = cfg.validatePayload({
			emojis: [
				{ id: 'cat_1', name: 'Super Chat', url: '/media/cat.webp' },
				{ id: 'cat_1', name: 'Doublon', url: '/media/cat2.webp' },
				{ id: 'bad', name: 'Bad', url: 'data:text/html,evil' }
			]
		});
		expect(validated.emojis).toHaveLength(1);
		expect(validated.emojis[0]).toEqual({
			id: 'cat_1',
			name: 'Super Chat',
			url: '/media/cat.webp'
		});
		expect(cfg.extractPreviews(validated)).toEqual(['/media/cat.webp']);
	});

	it('valide un pack font et sanitize les noms de font-family dangereux', () => {
		const cfg = getAssetPackConfig('font');
		const validated = cfg.validatePayload({
			fonts: [
				{
					id: 'f1',
					name: 'Inter',
					family: 'Inter',
					url: '/media/inter.woff2',
					format: 'woff2'
				},
				{
					id: 'f2',
					name: 'Evil',
					family: 'Evil"; body { display: none; }',
					url: '/media/evil.ttf',
					format: 'ttf'
				}
			]
		});
		expect(validated.fonts).toHaveLength(2);
		expect(validated.fonts[0].family).toBe('Inter');
		expect(validated.fonts[1].family).toBe('PackFont_f2');
		expect(cfg.extractMediaUrls(validated)).toEqual(['/media/inter.woff2', '/media/evil.ttf']);
	});

	it('valide et borne les paramètres numériques d’un pack filter', () => {
		const cfg = getAssetPackConfig('filter');
		const validated = cfg.validatePayload({
			filters: [
				{
					id: 'retro',
					name: 'Rétro',
					brightness: 99,
					contrast: -5,
					sepia: 0.6,
					blur: 50,
					previewUrl: '/media/retro.webp',
					targets: ['image']
				}
			]
		});
		expect(validated.filters).toHaveLength(1);
		expect(validated.filters[0]).toMatchObject({
			id: 'retro',
			name: 'Rétro',
			brightness: 2.5,
			contrast: 0.2,
			sepia: 0.6,
			blur: 20,
			previewUrl: '/media/retro.webp',
			targets: ['image']
		});
		expect(cfg.extractMediaUrls(validated)).toEqual(['/media/retro.webp']);
	});
});
