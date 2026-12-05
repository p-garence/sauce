import { auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { user, inviteKeys } from '$lib/server/db/schema';
import { eq, and, isNull, or } from 'drizzle-orm';
import { redirect, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

import { getInstanceSettings } from '$lib/server/instanceSettings';

const REGISTER_RATE_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_MAX_FAILED_ATTEMPTS = 10;
const failedRegisterAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

function isRegisterRateLimited(ip: string): boolean {
	const now = Date.now();
	for (const [key, entry] of failedRegisterAttemptsByIp) {
		if (entry.resetAt <= now) {
			failedRegisterAttemptsByIp.delete(key);
		}
	}

	const current = failedRegisterAttemptsByIp.get(ip);
	return !!current && current.resetAt > now && current.count >= REGISTER_MAX_FAILED_ATTEMPTS;
}

function recordFailedRegisterAttempt(ip: string): void {
	const now = Date.now();
	const current = failedRegisterAttemptsByIp.get(ip);
	if (!current || current.resetAt <= now) {
		failedRegisterAttemptsByIp.set(ip, { count: 1, resetAt: now + REGISTER_RATE_WINDOW_MS });
		return;
	}
	current.count += 1;
}

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		if (locals.user.isBanned) {
			throw redirect(302, '/banned');
		}
		throw redirect(302, locals.user.hasCompletedSetup ? '/flux' : '/setup');
	}
	return {};
};

export const actions: Actions = {
	// L'inscription via clé d'invitation
	registerWithKey: async ({ request, getClientAddress }) => {
		let clientIp = 'unknown';
		try {
			clientIp = getClientAddress();
		} catch {
			// Ignore si non disponible (ex: tests unitaires)
		}

		if (isRegisterRateLimited(clientIp)) {
			return fail(429, {
				message: 'Trop de tentatives. Veuillez réessayer dans quelques minutes.'
			});
		}

		const formData = await request.formData();
		const email = (formData.get('email') as string) || '';
		const password = (formData.get('password') as string) || '';
		const username = ((formData.get('username') as string) || '').trim();
		const key = ((formData.get('inviteKey') as string) || '').trim();

		if (!key) {
			return fail(400, { message: "La clé d'invitation est requise." });
		}
		if (!username || username.length < 3) {
			return fail(400, { message: "Le nom d'utilisateur doit contenir au moins 3 caractères." });
		}
		if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
			return fail(400, {
				message:
					"Le nom d'utilisateur ne peut contenir que des lettres, chiffres, points, tirets et underscores."
			});
		}
		if (!email || !email.includes('@') || !email.includes('.')) {
			return fail(400, { message: 'Veuillez saisir une adresse email valide.' });
		}
		if (!password || password.length < 8) {
			return fail(400, { message: 'Le mot de passe doit comporter au moins 8 caractères.' });
		}

		try {
			// 1. Vérification ciblée : est-ce que l'email OU le username existe déjà ?
			const [existingUser] = await db
				.select({ email: user.email, username: user.username })
				.from(user)
				.where(or(eq(user.email, email), eq(user.username, username)));

			if (existingUser) {
				if (existingUser.email === email) {
					return fail(400, { message: 'Cet email est déjà utilisé par un autre compte.' });
				}
				if (existingUser.username === username) {
					return fail(400, { message: "Ce nom d'utilisateur est déjà pris." });
				}
			}

			// 2. On cherche la clé dans la base de données
			const [validKey] = await db
				.select()
				.from(inviteKeys)
				.where(
					and(
						eq(inviteKeys.key, key),
						isNull(inviteKeys.usedBy) // Doit être null (non utilisée)
					)
				);

			if (!validKey) {
				recordFailedRegisterAttempt(clientIp);
				return fail(400, { message: "Clé d'invitation invalide ou déjà utilisée." });
			}

			// 3. On crée l'utilisateur avec Better Auth (Côté serveur !)
			const newUser = await auth.api.signUpEmail({
				body: { email, password, name: username },
				headers: request.headers
			});

			if (!newUser || !newUser.user) {
				return fail(500, { message: 'Erreur lors de la création du compte.' });
			}

			// 4. On met à jour la clé de façon atomique pour empêcher toute réutilisation concurrente
			const updatedKey = await db
				.update(inviteKeys)
				.set({ usedBy: newUser.user.id, usedAt: new Date() })
				.where(and(eq(inviteKeys.id, validKey.id), isNull(inviteKeys.usedBy)))
				.returning({ id: inviteKeys.id });

			if (updatedKey.length === 0) {
				await db.delete(user).where(eq(user.id, newUser.user.id));
				return fail(400, { message: "Clé d'invitation invalide ou déjà utilisée." });
			}

			const settings = await getInstanceSettings();
			const defaultPrivacy = settings.privacySettings;

			await db
				.update(user)
				.set({
					invitedById: validKey.createdBy,
					username: username,
					maxInvites: settings.contentDefaults.defaultMaxInvites,
					storageQuotaBytes: settings.mediaSettings.defaultStorageQuotaBytes,
					profileVisibility: {
						bio: true,
						site: false,
						age: false,
						genre: false,
						contactEmail: false,
						requireFollowRequest: defaultPrivacy.defaultRequireFollowRequest ?? false,
						requireMessageApproval: defaultPrivacy.defaultRequireMessageApproval ?? false,
						showFollowers: defaultPrivacy.defaultShowFollowers ?? true,
						showFollowing: defaultPrivacy.defaultShowFollowing ?? true,
						allowMentions: true
					}
				})
				.where(eq(user.id, newUser.user.id));
		} catch (error: unknown) {
			const err = error as { body?: { message?: string } };
			const errorMessage =
				err?.body?.message ||
				(error instanceof Error ? error.message : 'Impossible de créer le compte.');

			if (
				errorMessage.includes('email') ||
				(errorMessage.includes('unique constraint') && errorMessage.includes('email'))
			) {
				return fail(400, { message: 'Cet email est déjà utilisé par un autre compte.' });
			}
			if (errorMessage.includes('username') || errorMessage.includes('unique constraint')) {
				return fail(400, { message: "Ce nom d'utilisateur est déjà pris." });
			}

			return fail(400, { message: errorMessage });
		}

		throw redirect(302, '/setup');
	}
};
