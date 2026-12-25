import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockEnv } = vi.hoisted(() => ({
	mockEnv: {} as Record<string, string | undefined>
}));

vi.mock('$app/env/private', () => ({
	get ADMIN_SETUP_TOKEN() {
		return mockEnv.ADMIN_SETUP_TOKEN;
	},
	get INITIAL_ADMIN_EMAIL() {
		return mockEnv.INITIAL_ADMIN_EMAIL;
	}
}));

import {
	isSetupTokenRequired,
	verifySetupToken,
	isSetupTokenRateLimited,
	recordFailedSetupTokenAttempt,
	clearSetupTokenRateLimits
} from './setupToken.ts';

describe('setupToken (protection /admin-setup)', () => {
	beforeEach(() => {
		for (const key of Object.keys(mockEnv)) {
			delete mockEnv[key];
		}
		clearSetupTokenRateLimits();
	});

	it('autorise sans jeton lorsque ADMIN_SETUP_TOKEN est absent (rétrocompatibilité auto-hébergement)', () => {
		expect(isSetupTokenRequired()).toBe(false);
		expect(verifySetupToken(null)).toBe(true);
		expect(verifySetupToken('')).toBe(true);
	});

	it('exige et valide le jeton en temps constant lorsque ADMIN_SETUP_TOKEN est défini', () => {
		mockEnv.ADMIN_SETUP_TOKEN = 'super-secret-setup-token-123';

		expect(isSetupTokenRequired()).toBe(true);
		expect(verifySetupToken(null)).toBe(false);
		expect(verifySetupToken('')).toBe(false);
		expect(verifySetupToken('mauvais-jeton')).toBe(false);
		expect(verifySetupToken('super-secret-setup-token-123')).toBe(true);
		expect(verifySetupToken('  super-secret-setup-token-123  ')).toBe(true);
	});

	it('bloque une IP après 5 tentatives invalides', () => {
		const ip = '203.0.113.42';
		expect(isSetupTokenRateLimited(ip)).toBe(false);

		for (let i = 0; i < 4; i++) {
			recordFailedSetupTokenAttempt(ip);
			expect(isSetupTokenRateLimited(ip)).toBe(false);
		}

		recordFailedSetupTokenAttempt(ip);
		expect(isSetupTokenRateLimited(ip)).toBe(true);
	});
});
