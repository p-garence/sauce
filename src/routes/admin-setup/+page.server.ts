/**
 * @module routes/admin-setup/+page.server
 * @description Contrôleur de l'assistant d'initialisation de l'instance (/admin-setup).
 */

import { redirect, fail } from '@sveltejs/kit';
import { SYSTEM_USER_ID, createInitialAdminUser } from '#lib/server/admin.ts';
import { hasAnyRegisteredUser } from '#lib/server/users.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getLocalInstanceDomain } from '#lib/server/federation/index.ts';
import {
	applyInitialInstanceConfig,
	fetchVitrineDirectory,
	getAdminSetupEnvironmentStatus
} from '#lib/server/instance/adminSetup.ts';
import {
	getInitialAdminEmail,
	isSetupTokenRateLimited,
	isSetupTokenRequired,
	recordFailedSetupTokenAttempt,
	verifySetupToken
} from '#lib/server/instance/setupToken.ts';
import { DEFAULT_LOCALE } from '#lib/i18n/config.ts';
import { getServerAdminMessages } from '#lib/server/i18nContext.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, setHeaders, locals }) => {
	setHeaders({ 'Referrer-Policy': 'no-referrer' });

	if (await hasAnyRegisteredUser(SYSTEM_USER_ID)) {
		throw redirect(302, '/login');
	}

	const requiresToken = isSetupTokenRequired();
	const providedToken = (url.searchParams.get('token') || '').trim();
	const hasValidToken = !requiresToken || verifySetupToken(providedToken);

	const settings = await getInstanceSettings();
	const localDomain = getLocalInstanceDomain(url.origin);
	const [directoryInstances, envStatus] = await Promise.all([
		fetchVitrineDirectory(localDomain),
		Promise.resolve(getAdminSetupEnvironmentStatus())
	]);

	return {
		requiresToken,
		hasValidToken,
		setupToken: requiresToken && hasValidToken ? providedToken : '',
		initialEmail: getInitialAdminEmail(),
		defaultInstanceName: settings.generalSettings.instanceName || 'Sauce et Ail',
		defaultInstanceDescription: settings.generalSettings.instanceDescription || '',
		defaultInstanceLocale: settings.generalSettings.defaultLocale || DEFAULT_LOCALE,
		i18nAdminMessages: getServerAdminMessages(locals.locale ?? DEFAULT_LOCALE),
		directoryInstances,
		...envStatus
	};
};

export const actions: Actions = {
	default: async ({ request, url, getClientAddress }) => {
		if (await hasAnyRegisteredUser(SYSTEM_USER_ID)) {
			return fail(403, { message: 'Un administrateur est déjà configuré.', step: 1 });
		}

		const formData = await request.formData();

		if (isSetupTokenRequired()) {
			let clientIp = 'unknown';
			try {
				clientIp = getClientAddress();
			} catch {
				// Ignore si non disponible
			}

			if (isSetupTokenRateLimited(clientIp)) {
				return fail(429, {
					message: 'Trop de tentatives invalides. Veuillez réessayer dans quelques minutes.',
					step: 1
				});
			}

			const submittedToken =
				((formData.get('setupToken') as string) || '').trim() ||
				(url.searchParams.get('token') || '').trim();

			if (!verifySetupToken(submittedToken)) {
				recordFailedSetupTokenAttempt(clientIp);
				return fail(403, { message: "Jeton d'initialisation invalide ou manquant.", step: 1 });
			}
		}

		const email = ((formData.get('identifier') as string) || '').trim();
		const password = (formData.get('secretKey') as string) || '';
		const username = ((formData.get('username') as string) || '').trim();

		if (!email || !password || !username) {
			return fail(400, {
				message: 'Tous les champs du compte administrateur sont requis.',
				step: 1
			});
		}
		if (username.length < 3) {
			return fail(400, {
				message: "Le nom d'utilisateur doit contenir au moins 3 caractères.",
				step: 1
			});
		}
		if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
			return fail(400, {
				message:
					"Le nom d'utilisateur ne peut contenir que des lettres, chiffres, points, tirets et underscores.",
				step: 1
			});
		}
		if (!email.includes('@') || !email.includes('.')) {
			return fail(400, { message: 'Veuillez saisir une adresse email valide.', step: 1 });
		}
		if (password.length < 8) {
			return fail(400, {
				message: 'Le mot de passe doit comporter au moins 8 caractères.',
				step: 1
			});
		}

		try {
			const res = await createInitialAdminUser({
				email,
				password,
				username,
				headers: request.headers
			});

			if (!res.ok) {
				return fail(res.status, { message: res.message, step: 1 });
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Erreur de création.';
			return fail(400, { message: errorMessage, step: 1 });
		}

		await applyInitialInstanceConfig(formData, url.origin);

		throw redirect(302, '/setup');
	}
};
