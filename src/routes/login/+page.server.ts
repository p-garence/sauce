import { redirect, fail } from '@sveltejs/kit';
import { registerUserWithInviteKey } from '#lib/server/users.ts';
import { tServer } from '#lib/server/i18nContext.ts';
import type { Actions, PageServerLoad } from './$types';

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
	registerWithKey: async ({ request, getClientAddress, locals }) => {
		const locale = locals.locale;
		let clientIp = 'unknown';
		try {
			clientIp = getClientAddress();
		} catch {
			// Ignore si non disponible (ex: tests unitaires)
		}

		if (isRegisterRateLimited(clientIp)) {
			return fail(429, {
				message: tServer(locale, 'server.errors.tooManyAttempts')
			});
		}

		const formData = await request.formData();
		const email = (formData.get('email') as string) || '';
		const password = (formData.get('password') as string) || '';
		const username = ((formData.get('username') as string) || '').trim();
		const key = ((formData.get('inviteKey') as string) || '').trim();

		if (!key) {
			return fail(400, { message: tServer(locale, 'server.errors.inviteKeyRequired') });
		}
		if (!username || username.length < 3) {
			return fail(400, { message: tServer(locale, 'server.errors.usernameTooShort') });
		}
		if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
			return fail(400, {
				message: tServer(locale, 'server.errors.usernameInvalidChars')
			});
		}
		if (!email || !email.includes('@') || !email.includes('.')) {
			return fail(400, { message: tServer(locale, 'server.errors.emailInvalid') });
		}
		if (!password || password.length < 8) {
			return fail(400, { message: tServer(locale, 'server.errors.passwordTooShort') });
		}

		try {
			const res = await registerUserWithInviteKey({
				email,
				password,
				username,
				key,
				headers: request.headers
			});

			if (!res.ok) {
				if (res.invalidKey) {
					recordFailedRegisterAttempt(clientIp);
				}
				return fail(res.status, { message: res.message });
			}
		} catch (error: unknown) {
			const err = error as { body?: { message?: string } };
			const errorMessage =
				err?.body?.message ||
				(error instanceof Error
					? error.message
					: tServer(locale, 'server.errors.accountCreationFailed'));

			if (
				errorMessage.includes('email') ||
				(errorMessage.includes('unique constraint') && errorMessage.includes('email'))
			) {
				return fail(400, { message: tServer(locale, 'server.errors.emailAlreadyUsed') });
			}
			if (errorMessage.includes('username') || errorMessage.includes('unique constraint')) {
				return fail(400, { message: tServer(locale, 'server.errors.usernameAlreadyTaken') });
			}

			return fail(400, { message: errorMessage });
		}

		throw redirect(302, '/setup');
	}
};
