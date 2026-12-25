/**
 * @module i18n/config
 * @description Registre des langues supportées (extensible aux langues régionales) et résolution déterministe de la locale.
 */

import { dev } from '$app/env';

export interface LocaleDefinition {
	code: string;
	nativeLabel: string;
	bcp47: string;
	fallbackLocale: string;
	/** Langue virtuelle de diagnostic (sans fichiers JSON, uniquement exposée en dev). */
	virtual?: boolean;
}

const PRODUCTION_LOCALES = [
	{
		code: 'fr',
		nativeLabel: 'Français',
		bcp47: 'fr-FR',
		fallbackLocale: 'fr'
	},
	{
		code: 'en',
		nativeLabel: 'English',
		bcp47: 'en-US',
		fallbackLocale: 'fr'
	}
] as const satisfies readonly LocaleDefinition[];

const DEV_BLANK_LOCALE = {
	code: 'blank',
	nativeLabel: '🧪 Vide (audit i18n)',
	bcp47: 'fr-FR',
	fallbackLocale: 'fr',
	virtual: true
} as const satisfies LocaleDefinition;

export const BLANK_LOCALE = DEV_BLANK_LOCALE.code;

export const SUPPORTED_LOCALES: readonly LocaleDefinition[] = dev
	? [...PRODUCTION_LOCALES, DEV_BLANK_LOCALE]
	: PRODUCTION_LOCALES;

export type SupportedLocale =
	(typeof PRODUCTION_LOCALES)[number]['code'] | typeof DEV_BLANK_LOCALE.code;
export type InstanceDefaultLocale = SupportedLocale | 'auto';

export const DEFAULT_LOCALE: SupportedLocale = 'fr';
export const LOCALE_COOKIE_NAME = 'sauce_locale';

const LOCALE_MAP = new Map<string, LocaleDefinition>(
	SUPPORTED_LOCALES.map((def) => [def.code, def])
);

export function isSupportedLocale(raw: string | null | undefined): raw is SupportedLocale {
	if (!raw) return false;
	return LOCALE_MAP.has(raw.trim().toLowerCase());
}

export function getLocaleDefinition(locale: string | null | undefined): LocaleDefinition {
	const code = (locale || '').trim().toLowerCase();
	return LOCALE_MAP.get(code) ?? SUPPORTED_LOCALES[0];
}

export function normalizeUserLocale(raw: string | null | undefined): SupportedLocale | null {
	const code = (raw || '').trim().toLowerCase();
	if (!code || code === 'default' || code === 'instance') return null;
	return isSupportedLocale(code) ? code : null;
}

export function normalizeInstanceDefaultLocale(
	raw: string | null | undefined
): InstanceDefaultLocale {
	const code = (raw || '').trim().toLowerCase();
	if (code === 'auto') return 'auto';
	return isSupportedLocale(code) ? code : DEFAULT_LOCALE;
}

/**
 * Parse l'en-tête HTTP Accept-Language (ex: "en-US,en;q=0.9,fr;q=0.8")
 * et retourne la première langue supportée ou null.
 */
export function parseAcceptLanguage(header: string | null | undefined): SupportedLocale | null {
	if (!header) return null;

	const candidates = header
		.split(',')
		.map((part) => {
			const [rawTag, ...params] = part.trim().split(';');
			let q = 1;
			for (const p of params) {
				const [k, v] = p.trim().split('=');
				if (k === 'q' && v) {
					const parsed = Number.parseFloat(v);
					if (Number.isFinite(parsed)) q = parsed;
				}
			}
			return { tag: (rawTag || '').trim().toLowerCase(), q };
		})
		.filter((item) => item.tag.length > 0 && item.q > 0)
		.sort((a, b) => b.q - a.q);

	for (const { tag } of candidates) {
		if (isSupportedLocale(tag)) return tag;
		const base = tag.split('-')[0];
		if (isSupportedLocale(base)) return base;
	}

	return null;
}

/**
 * Résout la langue finale d'une requête selon l'ordre de priorité :
 * 1. Préférence du compte connecté (`userLocale`)
 * 2. Cookie `sauce_locale` (visiteur non connecté ou changement récent)
 * 3. Langue par défaut définie par l'admin (`instanceDefaultLocale`) :
 *    - Si code précis (ex. 'fr', 'en', future langue régionale 'oc') -> utilisé directement
 *    - Si 'auto' -> détection Accept-Language -> repli 'fr'
 */
export function resolveRequestLocale(input: {
	userLocale?: string | null;
	cookieLocale?: string | null;
	instanceDefaultLocale?: string | null;
	acceptLanguage?: string | null;
}): SupportedLocale {
	const fromUser = normalizeUserLocale(input.userLocale);
	if (fromUser) return fromUser;

	const fromCookie = normalizeUserLocale(input.cookieLocale);
	if (fromCookie) return fromCookie;

	const instanceDefault = normalizeInstanceDefaultLocale(input.instanceDefaultLocale);
	if (instanceDefault !== 'auto') {
		return instanceDefault;
	}

	return parseAcceptLanguage(input.acceptLanguage) ?? DEFAULT_LOCALE;
}
