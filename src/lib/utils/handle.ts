/**
 * @module utils/handle
 * @description Formatage normalisé des pseudos fédérés sous la forme `pseudo@instance.tld` (sans `@` initial).
 */

/**
 * Formate un identifiant utilisateur au format canonique `pseudo@domaine.tld` (sans `@` au début).
 * - Pour un compte distant (`pseudo@autre-instance.tld`), retire un éventuel `@` initial et le conserve tel quel.
 * - Pour un compte local (`pseudo`), ajoute `@${localDomain}` si `localDomain` est renseigné.
 */
export function formatUserHandle(
	username: string | null | undefined,
	localDomain?: string | null
): string {
	const cleaned = (username || '').trim().replace(/^@+/, '');
	if (!cleaned) return '';
	if (cleaned.includes('@')) return cleaned;

	const domain = (localDomain || '')
		.trim()
		.replace(/^https?:\/\//i, '')
		.replace(/\/+$/, '');
	if (!domain) return cleaned;

	return `${cleaned}@${domain}`;
}

/**
 * Découpe un identifiant utilisateur en `{ username, domain }`.
 * - Pour un compte local (`alice`) : `{ username: 'alice', domain: null }`.
 * - Pour un compte distant (`bob@autre.org`) : `{ username: 'bob', domain: 'autre.org' }`.
 */
export function splitUserHandle(username: string | null | undefined): {
	username: string;
	domain: string | null;
} {
	const cleaned = (username || '').trim().replace(/^@+/, '');
	if (!cleaned) return { username: '', domain: null };
	const atIndex = cleaned.indexOf('@');
	if (atIndex === -1) {
		return { username: cleaned, domain: null };
	}
	const localPart = cleaned.slice(0, atIndex);
	const domainPart = cleaned.slice(atIndex + 1).trim();
	return {
		username: localPart,
		domain: domainPart || null
	};
}
