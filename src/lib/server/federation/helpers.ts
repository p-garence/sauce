/**
 * @module server/federation/helpers
 * @description Utilitaires purs (sans dépendance BDD) pour le parsing d'identifiants fédérés
 * et le calcul des priorités d'origine des demandes.
 */

import { normalizeInstanceDomain } from './network';

export interface ParsedFederatedHandle {
	username: string;
	domain: string;
	fullHandle: string;
}

/**
 * Parse un identifiant fédéré de la forme `alice@domaine.tld` ou `@alice@domaine.tld`.
 * Retourne `null` si ce n'est pas un handle fédéré valide.
 */
export function parseFederatedHandle(raw: string): ParsedFederatedHandle | null {
	const cleaned = raw.trim().replace(/^@+/, '');
	const atIndex = cleaned.indexOf('@');
	if (atIndex <= 0 || atIndex !== cleaned.lastIndexOf('@')) {
		return null;
	}

	const rawUser = cleaned.slice(0, atIndex).trim().toLowerCase();
	const rawDomain = cleaned.slice(atIndex + 1).trim();
	if (!rawUser || !/^[a-z0-9._-]{1,64}$/.test(rawUser)) {
		return null;
	}

	let domain: string;
	try {
		domain = normalizeInstanceDomain(rawDomain);
	} catch {
		return null;
	}

	// Un domaine distant doit contenir au moins un point ou être localhost (en dev local)
	const hostOnly = domain.split(':')[0];
	if (!hostOnly.includes('.') && hostOnly !== 'localhost') {
		return null;
	}

	return {
		username: rawUser,
		domain,
		fullHandle: `${rawUser}@${domain}`
	};
}

/**
 * Indique si un identifiant de post est un identifiant éphémère fédéré (`fed:<domaine>:<uuid>`).
 */
export function isEphemeralFederatedPostId(rawId?: string | null): boolean {
	return Boolean(rawId && rawId.startsWith('fed:'));
}

/**
 * Parse un identifiant de post fédéré éphémère de la forme `fed:<domaine[:port]>:<remotePostId>`.
 */
export function parseEphemeralFederatedPostId(
	rawId: string
): { domain: string; remotePostId: string } | null {
	if (!rawId || !rawId.startsWith('fed:')) return null;
	const rest = rawId.slice(4);
	const lastColon = rest.lastIndexOf(':');
	if (lastColon <= 0 || lastColon >= rest.length - 1) return null;

	const rawDomain = rest.slice(0, lastColon);
	const remotePostId = rest.slice(lastColon + 1).trim();
	if (!remotePostId) return null;

	try {
		const domain = normalizeInstanceDomain(rawDomain);
		return { domain, remotePostId };
	} catch {
		return null;
	}
}

/**
 * Calcule la priorité d'une demande entrante (abonnement ou message) :
 * - `0` : utilisateur local de l'instance
 * - `1` : instance amie (`friendshipStatus === 'accepted'`)
 * - `2` : instance externe (`known`)
 */
export function computeRequestOriginPriority(params: {
	isRemote: boolean;
	isFriendInstance: boolean;
}): number {
	if (!params.isRemote) return 0;
	if (params.isFriendInstance) return 1;
	return 2;
}
