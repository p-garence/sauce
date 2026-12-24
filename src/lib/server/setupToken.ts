/**
 * @module server/setupToken
 * @description Vérification en temps constant et limitation de tentatives pour le jeton optionnel
 * ADMIN_SETUP_TOKEN protégeant la route /admin-setup sur les instances hébergées.
 */

import crypto from 'node:crypto';
import { ADMIN_SETUP_TOKEN, INITIAL_ADMIN_EMAIL } from '$app/env/private';

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const failedAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

/**
 * Retourne le jeton `ADMIN_SETUP_TOKEN` configuré dans l'environnement, ou `null` s'il est absent.
 */
export function getConfiguredSetupToken(): string | null {
	const raw = (ADMIN_SETUP_TOKEN || '').trim();
	return raw.length > 0 ? raw : null;
}

/**
 * Retourne l'adresse email d'administrateur pré-remplie (`INITIAL_ADMIN_EMAIL`) si configurée.
 */
export function getInitialAdminEmail(): string {
	return (INITIAL_ADMIN_EMAIL || '').trim();
}

/**
 * Indique si un jeton d'initialisation est exigé pour accéder à `/admin-setup`.
 */
export function isSetupTokenRequired(): boolean {
	return getConfiguredSetupToken() !== null;
}

/**
 * Compare le jeton fourni avec ADMIN_SETUP_TOKEN en temps constant (via SHA-256 + timingSafeEqual).
 * Retourne `true` si aucun ADMIN_SETUP_TOKEN n'est configuré (mode auto-hébergement par défaut).
 */
export function verifySetupToken(provided: string | null | undefined): boolean {
	const expected = getConfiguredSetupToken();
	if (!expected) return true;

	const candidate = (provided || '').trim();
	if (!candidate) return false;

	const expectedDigest = crypto.createHash('sha256').update(expected).digest();
	const candidateDigest = crypto.createHash('sha256').update(candidate).digest();
	return crypto.timingSafeEqual(expectedDigest, candidateDigest);
}

/**
 * Vérifie si une adresse IP a dépassé le quota d'échecs de jeton sur la fenêtre glissante.
 */
export function isSetupTokenRateLimited(ip: string): boolean {
	const now = Date.now();
	for (const [key, entry] of failedAttemptsByIp) {
		if (entry.resetAt <= now) {
			failedAttemptsByIp.delete(key);
		}
	}

	const current = failedAttemptsByIp.get(ip);
	return Boolean(current && current.resetAt > now && current.count >= MAX_FAILED_ATTEMPTS);
}

/**
 * Enregistre une tentative invalide de jeton d'initialisation pour l'adresse IP donnée.
 */
export function recordFailedSetupTokenAttempt(ip: string): void {
	const now = Date.now();
	const current = failedAttemptsByIp.get(ip);
	if (!current || current.resetAt <= now) {
		failedAttemptsByIp.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
		return;
	}
	current.count += 1;
}

/**
 * Réinitialise les compteurs de limitation de tentatives (usage principal : tests).
 */
export function clearSetupTokenRateLimits(): void {
	failedAttemptsByIp.clear();
}
