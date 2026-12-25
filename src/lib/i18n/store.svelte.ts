/**
 * @module i18n/store
 * @description Store réactif Svelte 5 côté client + pont SSR isolé par requête (via AsyncLocalStorage côté serveur).
 * Garantit zéro fuite de langue entre utilisateurs en SSR et zéro FOUC à l'hydratation.
 */

import { untrack } from 'svelte';
import { browser } from '$app/env';
import {
	BLANK_LOCALE,
	DEFAULT_LOCALE,
	getLocaleDefinition,
	LOCALE_COOKIE_NAME,
	type SupportedLocale
} from './config.ts';
import { loadClientAdminMessages, loadClientAppMessages } from './clientLoaders.ts';
import {
	lookupArrayFromTrees,
	lookupPath,
	translateFromTrees,
	type MessageTree,
	type TranslationParams
} from './translator.ts';

type ServerResolver = {
	getLocale: () => SupportedLocale;
	translate: (key: string, params?: TranslationParams) => string;
	getArray: (key: string) => string[] | null;
};

let serverResolver: ServerResolver | null = null;

/**
 * Enregistré une seule fois côté serveur (`hooks.server.ts`) pour isoler le SSR par requête
 * sans importer `node:async_hooks` dans le bundle client.
 */
export function registerServerI18nResolver(resolver: ServerResolver): void {
	serverResolver = resolver;
}

function writeLocaleCookie(locale: SupportedLocale | null): void {
	if (!browser) return;
	try {
		if (locale) {
			document.cookie = `${LOCALE_COOKIE_NAME}=${encodeURIComponent(locale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
		} else {
			document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
		}
	} catch {
		// Ignorer si cookies bloqués
	}
}

class ClientI18nStore {
	locale = $state<SupportedLocale>(DEFAULT_LOCALE);
	messages = $state<MessageTree>({});
	fallbackMessages = $state<MessageTree>({});
	adminLoaded = $state(false);
	private initialized = false;

	/**
	 * Initialisation synchrone appelée au top-level de `+layout.svelte` avec les données SSR.
	 */
	hydrate(
		nextLocale: SupportedLocale,
		nextMessages: MessageTree,
		nextFallback?: MessageTree
	): void {
		if (!browser) return;
		const prevMessages = untrack(() => this.messages);
		this.locale = nextLocale;
		this.messages = { ...prevMessages, ...nextMessages };
		if (nextFallback) {
			const prevFallback = untrack(() => this.fallbackMessages);
			this.fallbackMessages = { ...prevFallback, ...nextFallback };
		}
		this.initialized = true;
		document.documentElement.lang = nextLocale;
	}

	mergeNamespace(extraMessages: MessageTree, isAdmin = false): void {
		if (!browser) return;
		const prevMessages = untrack(() => this.messages);
		this.messages = { ...prevMessages, ...extraMessages };
		if (isAdmin) {
			this.adminLoaded = true;
		}
	}

	async switchLocale(
		nextLocale: SupportedLocale,
		options: { persistCookie?: boolean; cookieValue?: SupportedLocale | null } = {}
	): Promise<void> {
		if (!browser) return;
		const appMsgs = await loadClientAppMessages(nextLocale);
		const adminMsgs = this.adminLoaded ? await loadClientAdminMessages(nextLocale) : {};
		this.locale = nextLocale;
		this.messages = { ...appMsgs, ...adminMsgs };
		this.initialized = true;
		document.documentElement.lang = nextLocale;
		if (options.persistCookie !== false) {
			writeLocaleCookie(options.cookieValue !== undefined ? options.cookieValue : nextLocale);
		}
	}

	isReady(): boolean {
		return this.initialized;
	}
}

export const i18nStore = new ClientI18nStore();

export function getActiveLocale(): SupportedLocale {
	if (!browser && serverResolver) {
		return serverResolver.getLocale();
	}
	return i18nStore.locale;
}

export function t(key: string, params?: TranslationParams): string {
	if (!browser && serverResolver) {
		return serverResolver.translate(key, params);
	}
	if (i18nStore.locale === BLANK_LOCALE) {
		const exists =
			lookupPath(i18nStore.messages, key) !== null ||
			lookupPath(i18nStore.fallbackMessages, key) !== null;
		return exists ? '' : `⚠️ ${key}`;
	}
	const def = getLocaleDefinition(i18nStore.locale);
	return translateFromTrees(i18nStore.messages, i18nStore.fallbackMessages, key, params, def.bcp47);
}

export function tArray(key: string): string[] | null {
	if (!browser && serverResolver) {
		return serverResolver.getArray(key);
	}
	const arr = lookupArrayFromTrees(i18nStore.messages, i18nStore.fallbackMessages, key);
	if (i18nStore.locale === BLANK_LOCALE && arr) {
		return arr.map(() => '');
	}
	return arr;
}
