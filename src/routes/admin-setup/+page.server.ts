import { redirect, fail } from '@sveltejs/kit';
import { SYSTEM_USER_ID, createInitialAdminUser } from '$lib/server/admin';
import { hasAnyRegisteredUser } from '$lib/server/users';
import {
	getInitialAdminEmail,
	isSetupTokenRateLimited,
	isSetupTokenRequired,
	recordFailedSetupTokenAttempt,
	verifySetupToken
} from '$lib/server/setupToken';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, setHeaders }) => {
	setHeaders({ 'Referrer-Policy': 'no-referrer' });

	// SÉCURITÉ & OPTIMISATION : On cherche juste si 1 utilisateur réel existe (hors compte système)
	if (await hasAnyRegisteredUser(SYSTEM_USER_ID)) {
		throw redirect(302, '/login');
	}

	const requiresToken = isSetupTokenRequired();
	const providedToken = (url.searchParams.get('token') || '').trim();
	const hasValidToken = !requiresToken || verifySetupToken(providedToken);

	return {
		requiresToken,
		hasValidToken,
		setupToken: requiresToken && hasValidToken ? providedToken : '',
		initialEmail: getInitialAdminEmail()
	};
};

export const actions: Actions = {
	default: async ({ request, url, getClientAddress }) => {
		if (await hasAnyRegisteredUser(SYSTEM_USER_ID)) {
			return fail(403, { message: 'Un administrateur est déjà configuré.' });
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
					message: 'Trop de tentatives invalides. Veuillez réessayer dans quelques minutes.'
				});
			}

			const submittedToken =
				((formData.get('setupToken') as string) || '').trim() ||
				(url.searchParams.get('token') || '').trim();

			if (!verifySetupToken(submittedToken)) {
				recordFailedSetupTokenAttempt(clientIp);
				return fail(403, { message: "Jeton d'initialisation invalide ou manquant." });
			}
		}

		const email = ((formData.get('identifier') as string) || '').trim();
		const password = (formData.get('secretKey') as string) || '';
		const username = ((formData.get('username') as string) || '').trim();

		if (!email || !password || !username) {
			return fail(400, { message: 'Tous les champs sont requis.' });
		}
		if (username.length < 3) {
			return fail(400, { message: "Le nom d'utilisateur doit contenir au moins 3 caractères." });
		}
		if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
			return fail(400, {
				message:
					"Le nom d'utilisateur ne peut contenir que des lettres, chiffres, points, tirets et underscores."
			});
		}
		if (!email.includes('@') || !email.includes('.')) {
			return fail(400, { message: 'Veuillez saisir une adresse email valide.' });
		}
		if (password.length < 8) {
			return fail(400, { message: 'Le mot de passe doit comporter au moins 8 caractères.' });
		}

		try {
			const res = await createInitialAdminUser({
				email,
				password,
				username,
				headers: request.headers
			});

			if (!res.ok) {
				return fail(res.status, { message: res.message });
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Erreur de création.';
			return fail(400, { message: errorMessage });
		}

		// Succès ! On l'envoie sur /setup comme un utilisateur normal
		throw redirect(302, '/setup');
	}
};
