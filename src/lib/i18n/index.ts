/**
 * @module i18n
 * @description Façade publique du système d'internationalisation (client + SSR).
 */

export {
	DEFAULT_LOCALE,
	LOCALE_COOKIE_NAME,
	SUPPORTED_LOCALES,
	getLocaleDefinition,
	isSupportedLocale,
	normalizeInstanceDefaultLocale,
	normalizeUserLocale,
	parseAcceptLanguage,
	resolveRequestLocale,
	type InstanceDefaultLocale,
	type LocaleDefinition,
	type SupportedLocale
} from './config.ts';

export {
	getActiveLocale,
	i18nStore,
	registerServerI18nResolver,
	t,
	tArray
} from './store.svelte.ts';

export {
	interpolate,
	lookupArrayFromTrees,
	lookupPath,
	translateFromTrees,
	type MessageTree,
	type MessageValue,
	type PluralMessage,
	type TranslationParams
} from './translator.ts';
