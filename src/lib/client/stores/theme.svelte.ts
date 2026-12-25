/**
 * @module client/stores/theme
 * @description Store réactif du thème d'affichage (`system`, `light`, `dark`),
 * synchronisé avec le compte utilisateur (BDD) et mis en cache localStorage pour éviter tout flash (FOUC).
 */

import { browser } from '$app/env';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'sauce_theme';
const THEME_COLORS: Record<'light' | 'dark', string> = {
	light: '#f8fafc',
	dark: '#0b1220'
};

export function normalizeThemePreference(raw: string | null | undefined): ThemePreference {
	if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
	return 'system';
}

function resolveEffectiveTheme(pref: ThemePreference): 'light' | 'dark' {
	if (pref === 'dark') return 'dark';
	if (pref === 'light') return 'light';
	if (browser && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
		return 'dark';
	}
	return 'light';
}

function applyThemeToDom(pref: ThemePreference) {
	if (!browser) return;
	const effective = resolveEffectiveTheme(pref);
	if (effective === 'dark') {
		document.documentElement.dataset.theme = 'dark';
	} else {
		delete document.documentElement.dataset.theme;
	}

	const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
	if (meta) {
		meta.setAttribute('content', THEME_COLORS[effective]);
	}
}

class ThemeStore {
	preference = $state<ThemePreference>('system');
	resolved = $state<'light' | 'dark'>('light');
	private initialized = false;

	constructor() {
		if (browser) {
			this.init();
		}
	}

	private init() {
		if (this.initialized) return;
		this.initialized = true;

		try {
			const stored = localStorage.getItem(STORAGE_KEY);
			this.preference = normalizeThemePreference(stored);
		} catch {
			this.preference = 'system';
		}

		this.resolved = resolveEffectiveTheme(this.preference);
		applyThemeToDom(this.preference);

		const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
		if (mediaQuery) {
			const onSystemChange = () => {
				if (this.preference === 'system') {
					this.resolved = resolveEffectiveTheme('system');
					applyThemeToDom('system');
				}
			};
			mediaQuery.addEventListener?.('change', onSystemChange);
		}
	}

	setPreference(next: ThemePreference) {
		this.preference = next;
		this.resolved = resolveEffectiveTheme(next);
		applyThemeToDom(next);
		if (browser) {
			try {
				localStorage.setItem(STORAGE_KEY, next);
			} catch {
				// Ignorer en navigation privée stricte
			}
		}
	}

	syncFromAccount(serverTheme: string | null | undefined) {
		if (!serverTheme) return;
		const normalized = normalizeThemePreference(serverTheme);
		if (normalized !== this.preference || this.resolved !== resolveEffectiveTheme(normalized)) {
			this.setPreference(normalized);
		}
	}
}

export const themeStore = new ThemeStore();
