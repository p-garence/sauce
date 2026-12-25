/**
 * @module client/utils/themeColors
 * @description Calcul pur des variables CSS dérivées à partir d'une couleur d'accent et d'une couleur de fond
 * (presets ou hex libre #RRGGBB), avec garantie de contraste lisible en mode clair comme en mode sombre.
 */

export interface ThemeColorsPreference {
	accent?: string | null;
	bg?: string | null;
}

export interface AccentPreset {
	id: string;
	label: string;
	value: string | null;
	swatch: string;
}

export interface BgPreset {
	id: string;
	label: string;
	value: string | null;
	light: string;
	surfaceLight: string;
	dark: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
	{ id: 'default', label: 'Bleu', value: null, swatch: '#0273b5' },
	{ id: 'indigo', label: 'Indigo', value: '#4f46e5', swatch: '#4f46e5' },
	{ id: 'violet', label: 'Violet', value: '#7c3aed', swatch: '#7c3aed' },
	{ id: 'emerald', label: 'Émeraude', value: '#059669', swatch: '#059669' },
	{ id: 'rose', label: 'Corail', value: '#e11d48', swatch: '#e11d48' },
	{ id: 'amber', label: 'Ambre', value: '#d97706', swatch: '#d97706' }
];

export const BG_PRESETS: BgPreset[] = [
	{
		id: 'default',
		label: 'Ardoise',
		value: null,
		light: '#f8fafc',
		surfaceLight: '#ffffff',
		dark: '#0b1220'
	},
	{
		id: 'neutral',
		label: 'Neutre',
		value: 'neutral',
		light: '#e5e7eb',
		surfaceLight: '#f5f6f7',
		dark: '#111113'
	},
	{
		id: 'sand',
		label: 'Sable',
		value: 'sand',
		light: '#eee2ce',
		surfaceLight: '#f9f2e6',
		dark: '#1a1612'
	},
	{
		id: 'sage',
		label: 'Sauge',
		value: 'sage',
		light: '#d8e8df',
		surfaceLight: '#edf5f0',
		dark: '#0d1914'
	},
	{
		id: 'lavender',
		label: 'Lavande',
		value: 'lavender',
		light: '#e4dcf6',
		surfaceLight: '#f3effb',
		dark: '#141024'
	}
];

const HEX_RE = /^#[0-9a-f]{6}$/i;
const BG_PRESET_MAP = new Map<string, BgPreset>(
	BG_PRESETS.filter((p) => p.value).map((p) => [p.value!, p])
);

export const MANAGED_THEME_CSS_VARS = [
	'--accent',
	'--accent-hover',
	'--accent-soft',
	'--accent-border',
	'--accent-text',
	'--text-on-accent',
	'--bg-page',
	'--bg-surface',
	'--bg-surface-glass',
	'--bg-subtle',
	'--bg-hover',
	'--bg-inverted',
	'--text-on-inverted',
	'--border-subtle',
	'--border-default',
	'--border-strong',
	'--text-primary',
	'--text-heading',
	'--text-secondary',
	'--text-muted',
	'--text-faint'
] as const;

export function isValidHexColor(raw: string | null | undefined): raw is string {
	return typeof raw === 'string' && HEX_RE.test(raw.trim());
}

export function normalizeThemeColors(raw: ThemeColorsPreference | null | undefined): {
	accent: string | null;
	bg: string | null;
} {
	const rawAccent = raw?.accent?.trim().toLowerCase() || null;
	const rawBg = raw?.bg?.trim().toLowerCase() || null;

	const accent = rawAccent && HEX_RE.test(rawAccent) ? rawAccent : null;
	const bg = rawBg && BG_PRESET_MAP.has(rawBg) ? rawBg : null;

	return { accent, bg };
}

function hexToRgb(hex: string): [number, number, number] {
	const clean = hex.replace('#', '');
	return [
		parseInt(clean.slice(0, 2), 16),
		parseInt(clean.slice(2, 4), 16),
		parseInt(clean.slice(4, 6), 16)
	];
}

function rgbToHex(r: number, g: number, b: number): string {
	const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
	return (
		'#' +
		[clampByte(r), clampByte(g), clampByte(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
	);
}

export function mixHex(hexA: string, hexB: string, weightA: number): string {
	const [r1, g1, b1] = hexToRgb(hexA);
	const [r2, g2, b2] = hexToRgb(hexB);
	const w = Math.max(0, Math.min(1, weightA));
	return rgbToHex(r1 * w + r2 * (1 - w), g1 * w + g2 * (1 - w), b1 * w + b2 * (1 - w));
}

export function relativeLuminance(hex: string): number {
	const [r, g, b] = hexToRgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hex1: string, hex2: string): number {
	const l1 = relativeLuminance(hex1);
	const l2 = relativeLuminance(hex2);
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Ajuste une couleur d'accent vers le noir (fond clair) ou le blanc (fond sombre)
 * jusqu'à atteindre au moins 4.5:1 de contraste avec le fond de surface.
 */
function ensureReadableAccentText(
	accentHex: string,
	surfaceHex: string,
	isDarkSurface: boolean
): string {
	const target = isDarkSurface ? '#ffffff' : '#0f172a';
	if (contrastRatio(accentHex, surfaceHex) >= 4.5) return accentHex;
	for (let step = 1; step <= 10; step++) {
		const candidate = mixHex(accentHex, target, 1 - step * 0.08);
		if (contrastRatio(candidate, surfaceHex) >= 4.5) {
			return candidate;
		}
	}
	return isDarkSurface ? '#e2e8f0' : '#0f172a';
}

export function resolveBgHex(bg: string | null | undefined, mode: 'light' | 'dark'): string | null {
	if (!bg) return null;
	const preset = BG_PRESET_MAP.get(bg);
	if (preset) return mode === 'dark' ? preset.dark : preset.light;
	return null;
}

/**
 * Calcule le dictionnaire des variables CSS personnalisées à appliquer sur `:root`.
 * Retourne un objet vide si aucune couleur personnalisée n'est définie.
 */
export function computeCustomThemeVars(
	rawColors: ThemeColorsPreference | null | undefined,
	effectiveMode: 'light' | 'dark'
): { vars: Record<string, string>; themeColor: string } {
	const { accent, bg } = normalizeThemeColors(rawColors);
	const vars: Record<string, string> = {};

	const bgPreset = bg ? BG_PRESET_MAP.get(bg) : undefined;
	const resolvedBg = bgPreset ? (effectiveMode === 'dark' ? bgPreset.dark : bgPreset.light) : null;
	let surfaceHex = effectiveMode === 'dark' ? '#0f172a' : '#ffffff';
	let isDarkSurface = effectiveMode === 'dark';
	let themeColor = effectiveMode === 'dark' ? '#0b1220' : '#f8fafc';

	if (bgPreset && resolvedBg) {
		isDarkSurface = effectiveMode === 'dark';
		themeColor = resolvedBg;

		if (isDarkSurface) {
			const pageBg = resolvedBg;
			surfaceHex = mixHex(pageBg, '#ffffff', 0.94);
			const subtleBg = mixHex(pageBg, '#ffffff', 0.86);
			const hoverBg = mixHex(pageBg, '#ffffff', 0.76);
			const [sr, sg, sb] = hexToRgb(surfaceHex);

			vars['--bg-page'] = pageBg;
			vars['--bg-surface'] = surfaceHex;
			vars['--bg-surface-glass'] = `rgba(${sr}, ${sg}, ${sb}, 0.92)`;
			vars['--bg-subtle'] = subtleBg;
			vars['--bg-hover'] = hoverBg;
			vars['--bg-inverted'] = '#f8fafc';
			vars['--text-on-inverted'] = '#0f172a';
			vars['--border-subtle'] = mixHex(pageBg, '#ffffff', 0.88);
			vars['--border-default'] = mixHex(pageBg, '#ffffff', 0.78);
			vars['--border-strong'] = mixHex(pageBg, '#ffffff', 0.65);
			vars['--text-primary'] = '#f8fafc';
			vars['--text-heading'] = '#f1f5f9';
			vars['--text-secondary'] = '#cbd5e1';
			vars['--text-muted'] = '#94a3b8';
			vars['--text-faint'] = '#94a3b8';
		} else {
			const pageBg = resolvedBg;
			surfaceHex = bgPreset.surfaceLight;
			const subtleBg = mixHex(pageBg, '#0f172a', 0.94);
			const hoverBg = mixHex(pageBg, '#0f172a', 0.87);
			const [sr, sg, sb] = hexToRgb(surfaceHex);

			vars['--bg-page'] = pageBg;
			vars['--bg-surface'] = surfaceHex;
			vars['--bg-surface-glass'] = `rgba(${sr}, ${sg}, ${sb}, 0.92)`;
			vars['--bg-subtle'] = subtleBg;
			vars['--bg-hover'] = hoverBg;
			vars['--bg-inverted'] = '#0f172a';
			vars['--text-on-inverted'] = '#f8fafc';
			vars['--border-subtle'] = mixHex(pageBg, '#0f172a', 0.9);
			vars['--border-default'] = mixHex(pageBg, '#0f172a', 0.82);
			vars['--border-strong'] = mixHex(pageBg, '#0f172a', 0.7);
			vars['--text-primary'] = '#0f172a';
			vars['--text-heading'] = '#1e293b';
			vars['--text-secondary'] = '#475569';
			vars['--text-muted'] = '#5b697d';
			vars['--text-faint'] = '#64748b';
		}
	}

	if (accent) {
		const [ar, ag, ab] = hexToRgb(accent);
		const hover = isDarkSurface ? mixHex(accent, '#ffffff', 0.84) : mixHex(accent, '#000000', 0.82);
		const textOnAccent = relativeLuminance(accent) > 0.42 ? '#0f172a' : '#ffffff';
		const accentText = ensureReadableAccentText(accent, surfaceHex, isDarkSurface);

		vars['--accent'] = accent;
		vars['--accent-hover'] = hover;
		vars['--accent-soft'] = `rgba(${ar}, ${ag}, ${ab}, ${isDarkSurface ? '0.18' : '0.12'})`;
		vars['--accent-border'] = `rgba(${ar}, ${ag}, ${ab}, ${isDarkSurface ? '0.38' : '0.32'})`;
		vars['--accent-text'] = accentText;
		vars['--text-on-accent'] = textOnAccent;
	}

	return { vars, themeColor };
}
