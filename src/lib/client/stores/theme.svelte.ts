/**
 * @module client/stores/theme
 * @description Store réactif du thème (`system`, `light`, `dark`) et des couleurs personnalisées (`accent`, `bg`),
 * synchronisé avec le compte utilisateur (BDD) et mis en cache localStorage pour éviter tout flash (FOUC).
 */

import { browser } from '$app/env';
import {
	computeCustomThemeVars,
	MANAGED_THEME_CSS_VARS,
	normalizeThemeColors,
	type ThemeColorsPreference
} from '#lib/client/utils/themeColors.ts';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'sauce_theme';
const COLORS_STORAGE_KEY = 'sauce_theme_colors';
const VARS_STORAGE_KEY = 'sauce_theme_vars';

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

function applyThemeToDom(
	pref: ThemePreference,
	colors: { accent: string | null; bg: string | null }
) {
	if (!browser) return;
	const root = document.documentElement;
	const effective = resolveEffectiveTheme(pref);

	if (effective === 'dark') {
		root.dataset.theme = 'dark';
	} else {
		delete root.dataset.theme;
	}

	// Nettoie toutes les variables personnalisées avant de réappliquer
	for (const cssVar of MANAGED_THEME_CSS_VARS) {
		root.style.removeProperty(cssVar);
	}

	const { vars, themeColor } = computeCustomThemeVars(colors, effective);
	for (const [key, val] of Object.entries(vars)) {
		root.style.setProperty(key, val);
	}

	const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
	if (meta) {
		meta.setAttribute('content', themeColor);
	}

	try {
		if (Object.keys(vars).length > 0) {
			localStorage.setItem(VARS_STORAGE_KEY, JSON.stringify({ vars, themeColor }));
		} else {
			localStorage.removeItem(VARS_STORAGE_KEY);
		}
	} catch {
		// Ignorer en navigation privée stricte
	}
}

class ThemeStore {
	preference = $state<ThemePreference>('system');
	resolved = $state<'light' | 'dark'>('light');
	colors = $state<{ accent: string | null; bg: string | null }>({ accent: null, bg: null });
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
			const storedColors = localStorage.getItem(COLORS_STORAGE_KEY);
			if (storedColors) {
				this.colors = normalizeThemeColors(JSON.parse(storedColors) as ThemeColorsPreference);
			}
		} catch {
			this.preference = 'system';
			this.colors = { accent: null, bg: null };
		}

		this.resolved = resolveEffectiveTheme(this.preference);
		applyThemeToDom(this.preference, this.colors);

		const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
		if (mediaQuery) {
			const onSystemChange = () => {
				if (this.preference === 'system') {
					this.resolved = resolveEffectiveTheme('system');
					applyThemeToDom('system', this.colors);
				}
			};
			mediaQuery.addEventListener?.('change', onSystemChange);
		}
	}

	setPreference(next: ThemePreference) {
		this.preference = next;
		this.resolved = resolveEffectiveTheme(next);
		applyThemeToDom(next, this.colors);
		if (browser) {
			try {
				localStorage.setItem(STORAGE_KEY, next);
			} catch {
				// Ignorer en navigation privée stricte
			}
		}
	}

	setColors(next: ThemeColorsPreference) {
		const normalized = normalizeThemeColors(next);
		this.colors = normalized;
		applyThemeToDom(this.preference, normalized);
		if (browser) {
			try {
				if (normalized.accent || normalized.bg) {
					localStorage.setItem(COLORS_STORAGE_KEY, JSON.stringify(normalized));
				} else {
					localStorage.removeItem(COLORS_STORAGE_KEY);
				}
			} catch {
				// Ignorer en navigation privée stricte
			}
		}
	}

	syncFromAccount(
		serverTheme: string | null | undefined,
		serverColors?: ThemeColorsPreference | null
	) {
		const normalizedTheme = serverTheme ? normalizeThemePreference(serverTheme) : this.preference;
		const normalizedColors =
			serverColors !== undefined ? normalizeThemeColors(serverColors) : this.colors;

		const themeChanged =
			normalizedTheme !== this.preference ||
			this.resolved !== resolveEffectiveTheme(normalizedTheme);
		const colorsChanged =
			normalizedColors.accent !== this.colors.accent || normalizedColors.bg !== this.colors.bg;

		if (themeChanged) {
			this.preference = normalizedTheme;
			this.resolved = resolveEffectiveTheme(normalizedTheme);
			if (browser) {
				try {
					localStorage.setItem(STORAGE_KEY, normalizedTheme);
				} catch {
					// Ignorer
				}
			}
		}

		if (colorsChanged) {
			this.colors = normalizedColors;
			if (browser) {
				try {
					if (normalizedColors.accent || normalizedColors.bg) {
						localStorage.setItem(COLORS_STORAGE_KEY, JSON.stringify(normalizedColors));
					} else {
						localStorage.removeItem(COLORS_STORAGE_KEY);
					}
				} catch {
					// Ignorer
				}
			}
		}

		if (themeChanged || colorsChanged) {
			applyThemeToDom(this.preference, this.colors);
		}
	}
}

export const themeStore = new ThemeStore();
