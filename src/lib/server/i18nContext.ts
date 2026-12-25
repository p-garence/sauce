/**
 * @module server/i18nContext
 * @description Isolation SSR par requête (`AsyncLocalStorage`) et chargement serveur des 3 bundles (app, admin, server).
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import {
	BLANK_LOCALE,
	DEFAULT_LOCALE,
	getLocaleDefinition,
	normalizeInstanceDefaultLocale,
	normalizeUserLocale,
	type SupportedLocale
} from '#lib/i18n/config.ts';
import { registerServerI18nResolver } from '#lib/i18n/store.svelte.ts';
import {
	lookupArrayFromTrees,
	lookupPath,
	translateFromTrees,
	type MessageTree,
	type TranslationParams
} from '#lib/i18n/translator.ts';

import frCommon from '#lib/i18n/locales/fr/common.json';
import frAuth from '#lib/i18n/locales/fr/auth.json';
import frFeed from '#lib/i18n/locales/fr/feed.json';
import frPublish from '#lib/i18n/locales/fr/publish.json';
import frChat from '#lib/i18n/locales/fr/chat.json';
import frSettings from '#lib/i18n/locales/fr/settings.json';
import frAdmin from '#lib/i18n/locales/fr/admin.json';
import frServer from '#lib/i18n/locales/fr/server.json';

import enCommon from '#lib/i18n/locales/en/common.json';
import enAuth from '#lib/i18n/locales/en/auth.json';
import enFeed from '#lib/i18n/locales/en/feed.json';
import enPublish from '#lib/i18n/locales/en/publish.json';
import enChat from '#lib/i18n/locales/en/chat.json';
import enSettings from '#lib/i18n/locales/en/settings.json';
import enAdmin from '#lib/i18n/locales/en/admin.json';
import enServer from '#lib/i18n/locales/en/server.json';

const FR_APP_BUNDLE: MessageTree = {
	common: frCommon,
	auth: frAuth,
	feed: frFeed,
	publish: frPublish,
	chat: frChat,
	settings: frSettings
};

const APP_BUNDLES: Record<SupportedLocale, MessageTree> = {
	fr: FR_APP_BUNDLE,
	en: {
		common: enCommon,
		auth: enAuth,
		feed: enFeed,
		publish: enPublish,
		chat: enChat,
		settings: enSettings
	},
	blank: FR_APP_BUNDLE
};

const ADMIN_BUNDLES: Record<SupportedLocale, MessageTree> = {
	fr: { admin: frAdmin },
	en: { admin: enAdmin },
	blank: { admin: frAdmin }
};

const SERVER_BUNDLES: Record<SupportedLocale, MessageTree> = {
	fr: { ...APP_BUNDLES.fr, ...ADMIN_BUNDLES.fr, server: frServer },
	en: { ...APP_BUNDLES.en, ...ADMIN_BUNDLES.en, server: enServer },
	blank: { ...APP_BUNDLES.fr, ...ADMIN_BUNDLES.fr, server: frServer }
};

const localeStorage = new AsyncLocalStorage<SupportedLocale>();

export function getServerAppMessages(locale: SupportedLocale): MessageTree {
	return APP_BUNDLES[locale] ?? APP_BUNDLES[DEFAULT_LOCALE];
}

export function getServerAdminMessages(locale: SupportedLocale): MessageTree {
	return ADMIN_BUNDLES[locale] ?? ADMIN_BUNDLES[DEFAULT_LOCALE];
}

export function getServerRequestLocale(): SupportedLocale {
	return localeStorage.getStore() ?? DEFAULT_LOCALE;
}

export function runWithLocaleContext<T>(locale: SupportedLocale, fn: () => T): T {
	return localeStorage.run(locale, fn);
}

/**
 * Résout la locale cible d'un destinataire (e-mail, Web Push, valeurs par défaut)
 * à partir de sa préférence en base, puis de la langue par défaut de l'instance.
 */
export function resolveRecipientLocale(
	userLocale?: string | null,
	instanceDefaultLocale?: string | null
): SupportedLocale {
	const normalizedUser = normalizeUserLocale(userLocale);
	if (normalizedUser) return normalizedUser;
	const normalizedInstance = normalizeInstanceDefaultLocale(instanceDefaultLocale);
	if (normalizedInstance !== 'auto') return normalizedInstance;
	return DEFAULT_LOCALE;
}

/**
 * Traduit une clé côté serveur pour une locale explicite (ex. e-mails, push, erreurs API).
 */
export function tServer(locale: SupportedLocale, key: string, params?: TranslationParams): string {
	if (locale === BLANK_LOCALE) {
		const exists = lookupPath(SERVER_BUNDLES.fr, key) !== null;
		return exists ? '' : `⚠️ ${key}`;
	}
	const def = getLocaleDefinition(locale);
	const fallbackLocale = (def.fallbackLocale as SupportedLocale) || DEFAULT_LOCALE;
	return translateFromTrees(
		SERVER_BUNDLES[locale] ?? SERVER_BUNDLES[DEFAULT_LOCALE],
		SERVER_BUNDLES[fallbackLocale] ?? SERVER_BUNDLES[DEFAULT_LOCALE],
		key,
		params,
		def.bcp47
	);
}

export function tServerArray(locale: SupportedLocale, key: string): string[] | null {
	const def = getLocaleDefinition(locale);
	const fallbackLocale = (def.fallbackLocale as SupportedLocale) || DEFAULT_LOCALE;
	const arr = lookupArrayFromTrees(
		SERVER_BUNDLES[locale] ?? SERVER_BUNDLES[DEFAULT_LOCALE],
		SERVER_BUNDLES[fallbackLocale] ?? SERVER_BUNDLES[DEFAULT_LOCALE],
		key
	);
	if (locale === BLANK_LOCALE && arr) {
		return arr.map(() => '');
	}
	return arr;
}

// Enregistre automatiquement le pont SSR dès l'import de ce module côté serveur
registerServerI18nResolver({
	getLocale: getServerRequestLocale,
	translate: (key, params) => tServer(getServerRequestLocale(), key, params),
	getArray: (key) => tServerArray(getServerRequestLocale(), key)
});
