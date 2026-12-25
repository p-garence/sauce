import { describe, it, expect } from 'vitest';
import {
	computeCustomThemeVars,
	contrastRatio,
	normalizeThemeColors,
	resolveBgHex
} from './themeColors';

describe('themeColors', () => {
	it('normalise et rejette les valeurs invalides ou hex libre pour le fond', () => {
		expect(normalizeThemeColors({ accent: '#4F46E5', bg: 'sand' })).toEqual({
			accent: '#4f46e5',
			bg: 'sand'
		});
		expect(normalizeThemeColors({ accent: 'not-a-color', bg: '#123456' })).toEqual({
			accent: null,
			bg: null
		});
		expect(normalizeThemeColors({ accent: null, bg: 'javascript:alert(1)' })).toEqual({
			accent: null,
			bg: null
		});
	});

	it('résout les ambiances prédéfinies selon le mode clair ou sombre', () => {
		expect(resolveBgHex('sand', 'light')).toBe('#eee2ce');
		expect(resolveBgHex('sand', 'dark')).toBe('#1a1612');
		expect(resolveBgHex('#123456', 'light')).toBeNull();
	});

	it('garantit un texte lisible sur un accent très clair ou très sombre', () => {
		const yellow = computeCustomThemeVars({ accent: '#facc15' }, 'light');
		expect(yellow.vars['--text-on-accent']).toBe('#0f172a');
		expect(contrastRatio(yellow.vars['--accent-text'], '#ffffff')).toBeGreaterThanOrEqual(4.5);

		const indigo = computeCustomThemeVars({ accent: '#4f46e5' }, 'dark');
		expect(indigo.vars['--text-on-accent']).toBe('#ffffff');
		expect(contrastRatio(indigo.vars['--accent-text'], '#0f172a')).toBeGreaterThanOrEqual(4.5);
	});

	it('teinte à la fois le fond de page et les cartes en mode clair tout en gardant un contraste élevé', () => {
		const sandLight = computeCustomThemeVars({ bg: 'sand' }, 'light');
		expect(sandLight.vars['--bg-page']).toBe('#eee2ce');
		expect(sandLight.vars['--bg-surface']).toBe('#f9f2e6');
		expect(
			contrastRatio(sandLight.vars['--text-primary'], sandLight.vars['--bg-surface'])
		).toBeGreaterThanOrEqual(10);

		const sandDark = computeCustomThemeVars({ bg: 'sand' }, 'dark');
		expect(sandDark.vars['--bg-page']).toBe('#1a1612');
		expect(sandDark.vars['--text-primary']).toBe('#f8fafc');
	});
});
