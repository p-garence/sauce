import type { Handle } from '@sveltejs/kit/hooks';

// src/hooks.server.ts
import { building } from '$app/env';
import { auth } from '#lib/server/auth.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';

import { cleanupExpiredStories } from '#lib/server/stories/index.ts';
import { ensureOptimizationIndexes } from '#lib/server/db/indexes.ts';
import { ensureOwnerExists, ensureSystemUser } from '#lib/server/admin.ts';
import { initBackupScheduler } from '#lib/server/backup/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { startOutboxWorker } from '#lib/server/federation/index.ts';
import { LOCALE_COOKIE_NAME, resolveRequestLocale } from '#lib/i18n/config.ts';
import { runWithLocaleContext } from '#lib/server/i18nContext.ts';

let lastStoryCleanup = 0;
let hasInitBackupScheduler = false;

export const handle: Handle = async ({ event, resolve }) => {
	const reqStartTime = performance.now();

	// Interception des requêtes fantômes injectées par des extensions de navigateur (ex: pulltab)
	if (event.url.pathname.endsWith('__PULLTAB_CSS_URL__')) {
		return new Response('', {
			status: 200,
			headers: { 'Content-Type': 'text/css' }
		});
	}

	if (!building) {
		await ensureOptimizationIndexes();
		await ensureSystemUser().catch((e) => console.error('Erreur ensureSystemUser:', e));
		if (!hasInitBackupScheduler) {
			hasInitBackupScheduler = true;
			await ensureOwnerExists().catch((e) => console.error('Erreur ensureOwnerExists:', e));
			initBackupScheduler();
			startOutboxWorker();
		}
	}

	// SÉCURITÉ : Interdire l'inscription publique directe via l'API Better Auth (qui contournerait les clés d'invitation)
	if (event.url.pathname.startsWith('/api/auth/sign-up')) {
		return new Response(
			JSON.stringify({
				message: "L'inscription directe est désactivée. Utilisez une clé d'invitation."
			}),
			{
				status: 403,
				headers: { 'Content-Type': 'application/json' }
			}
		);
	}

	// Nettoyage périodique en tâche de fond (au maximum une fois par heure)
	const now = Date.now();
	if (!building && now - lastStoryCleanup > 3600 * 1000) {
		lastStoryCleanup = now;
		cleanupExpiredStories().catch((e) => console.error('Erreur cleanupExpiredStories:', e));
	}

	// 1. On récupère la session une seule fois pour peupler event.locals
	const authStartTime = performance.now();
	const session = await auth.api.getSession({ headers: event.request.headers });
	const authDuration = performance.now() - authStartTime;

	if (session && session.user.role !== 'system') {
		// SÉCURITÉ : Si l'utilisateur est banni, bloquer l'accès à l'application et rediriger vers /banned
		if (session.user.isBanned) {
			if (event.url.pathname !== '/banned' && !event.url.pathname.startsWith('/api/auth/')) {
				if (event.url.pathname.startsWith('/api/')) {
					return new Response(JSON.stringify({ error: 'Compte banni', isBanned: true }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' }
					});
				}
				return new Response(null, {
					status: 302,
					headers: { Location: '/banned' }
				});
			}
			event.locals.session = session.session;
			event.locals.user = session.user;
		} else {
			event.locals.session = session.session;
			event.locals.user = session.user;
		}
	} else {
		event.locals.session = null;
		event.locals.user = null;
	}

	// SÉCURITÉ MODE PRIVÉ : Si l'instance est privée, bloquer tout accès API / média non authentifié
	if (!building && !event.locals.user) {
		const isApiOrMedia =
			(event.url.pathname.startsWith('/api/') &&
				!event.url.pathname.startsWith('/api/auth/') &&
				event.url.pathname !== '/api/version') ||
			event.url.pathname.startsWith('/media/');

		if (isApiOrMedia) {
			const settings = await getInstanceSettings();
			if (!settings.privacySettings.isPublicInstance) {
				return new Response(JSON.stringify({ error: 'Non autorisé. Cette instance est privée.' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' }
				});
			}
		}
	}

	// 2. Résolution de la locale de la requête (compte -> cookie -> langue par défaut instance -> Accept-Language)
	const instanceSettingsForLocale = !building
		? await getInstanceSettings().catch(() => null)
		: null;
	const resolvedLocale = resolveRequestLocale({
		userLocale: (event.locals.user as { locale?: string | null } | null)?.locale,
		cookieLocale: event.cookies.get(LOCALE_COOKIE_NAME),
		instanceDefaultLocale: instanceSettingsForLocale?.generalSettings?.defaultLocale,
		acceptLanguage: event.request.headers.get('accept-language')
	});
	event.locals.locale = resolvedLocale;

	const localizedResolve: typeof resolve = (ev, opts) =>
		resolve(ev, {
			...opts,
			transformPageChunk: ({ html, done }) => {
				const withLang =
					resolvedLocale !== 'fr'
						? html.replace('<html lang="fr">', `<html lang="${resolvedLocale}">`)
						: html;
				return opts?.transformPageChunk
					? opts.transformPageChunk({ html: withLang, done })
					: withLang;
			}
		});

	// 3. On laisse svelteKitHandler gérer la requête dans le contexte AsyncLocalStorage de la locale
	const response = await runWithLocaleContext(resolvedLocale, () =>
		svelteKitHandler({ event, resolve: localizedResolve, auth, building })
	);

	// Ajout de l'en-tête standard Server-Timing (visible dans l'onglet Network des DevTools)
	const totalDuration = performance.now() - reqStartTime;
	response.headers.set(
		'Server-Timing',
		`total;dur=${totalDuration.toFixed(1)};desc="Total", auth;dur=${authDuration.toFixed(1)};desc="Auth"`
	);

	// Protection SEO : interdire l'indexation des chemins privés, d'administration et de l'API
	const privatePaths = [
		'/api',
		'/chat',
		'/creer_discussion',
		'/parametres',
		'/publier',
		'/modifier_post',
		'/modifier_profil',
		'/story',
		'/admin',
		'/admin-setup',
		'/setup'
	];
	if (privatePaths.some((p) => event.url.pathname.startsWith(p))) {
		response.headers.set('X-Robots-Tag', 'noindex, nofollow');
	}

	return response;
};
