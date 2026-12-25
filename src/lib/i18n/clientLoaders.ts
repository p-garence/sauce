/**
 * @module i18n/clientLoaders
 * @description Chargeurs dynamiques (code-splitting par langue et par namespace app/admin) côté client.
 * Aucun dictionnaire complet n'est bundlé statiquement dans le JS initial.
 */

import type { SupportedLocale } from './config.ts';
import type { MessageTree } from './translator.ts';

export async function loadClientAppMessages(locale: SupportedLocale): Promise<MessageTree> {
	if (locale === 'en') {
		const [common, auth, feed, publish, chat, settings] = await Promise.all([
			import('./locales/en/common.json'),
			import('./locales/en/auth.json'),
			import('./locales/en/feed.json'),
			import('./locales/en/publish.json'),
			import('./locales/en/chat.json'),
			import('./locales/en/settings.json')
		]);
		return {
			common: common.default,
			auth: auth.default,
			feed: feed.default,
			publish: publish.default,
			chat: chat.default,
			settings: settings.default
		};
	}

	const [common, auth, feed, publish, chat, settings] = await Promise.all([
		import('./locales/fr/common.json'),
		import('./locales/fr/auth.json'),
		import('./locales/fr/feed.json'),
		import('./locales/fr/publish.json'),
		import('./locales/fr/chat.json'),
		import('./locales/fr/settings.json')
	]);
	return {
		common: common.default,
		auth: auth.default,
		feed: feed.default,
		publish: publish.default,
		chat: chat.default,
		settings: settings.default
	};
}

export async function loadClientAdminMessages(locale: SupportedLocale): Promise<MessageTree> {
	if (locale === 'en') {
		const admin = await import('./locales/en/admin.json');
		return { admin: admin.default };
	}
	const admin = await import('./locales/fr/admin.json');
	return { admin: admin.default };
}
