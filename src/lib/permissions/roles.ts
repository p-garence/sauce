/**
 * @module lib/permissions/roles
 * @description Définition centralisée des rôles et règles d'autorisation (isomorphe client + serveur).
 *
 * Hiérarchie :
 * - `owner`  : Propriétaire / Super-administrateur (créé lors de /admin-setup). Accès complet + fonctions critiques.
 * - `admin`  : Co-administrateur nommé par l'owner. Gestion courante du réseau, sans fonctions critiques.
 * - `user`   : Membre standard.
 * - `system` : Compte système interne (`@serveur`), aucun droit d'accès admin, non modifiable.
 */

export type UserRole = 'owner' | 'admin' | 'user' | 'system';

export const SYSTEM_ACCOUNT_ID = 'server-system-user';

export interface RoleSubject {
	id: string;
	role?: string | null;
	isBanned?: boolean | null;
}

export function isOwner(role?: string | null): boolean {
	return role === 'owner';
}

export function isAdminOrOwner(role?: string | null): boolean {
	return role === 'owner' || role === 'admin';
}

export function isSystemRole(role?: string | null): boolean {
	return role === 'system';
}

export function canAccessAdminConsole(
	subject?: {
		role?: string | null;
		isBanned?: boolean | null;
	} | null
): boolean {
	return Boolean(subject && !subject.isBanned && isAdminOrOwner(subject.role));
}

export function canManageCriticalAdmin(
	subject?: {
		role?: string | null;
		isBanned?: boolean | null;
	} | null
): boolean {
	return Boolean(subject && !subject.isBanned && isOwner(subject.role));
}

/**
 * Vérifie si `actor` a le droit d'effectuer une action d'administration (ban, quota, nom, invitations, reset MDP)
 * sur `target`.
 * - Impossible sur soi-même ou sur le compte système.
 * - `owner` peut agir sur `admin` et `user` (jamais sur un autre `owner`).
 * - `admin` peut agir uniquement sur `user`.
 */
export function canManageTargetUser(
	actor?: RoleSubject | null,
	target?: { id: string; role?: string | null } | null
): boolean {
	if (!actor || !target || actor.isBanned) return false;
	if (actor.id === target.id) return false;
	if (target.id === SYSTEM_ACCOUNT_ID || target.role === 'system') return false;

	if (actor.role === 'owner') {
		return target.role !== 'owner';
	}
	if (actor.role === 'admin') {
		return target.role === 'user' || !target.role;
	}
	return false;
}

/**
 * Seul un `owner` peut nommer ou révoquer un co-administrateur (`admin` <-> `user`).
 */
export function canChangeUserRole(
	actor?: RoleSubject | null,
	target?: { id: string; role?: string | null } | null
): boolean {
	if (!actor || !target || actor.isBanned) return false;
	if (actor.role !== 'owner') return false;
	if (actor.id === target.id) return false;
	if (target.id === SYSTEM_ACCOUNT_ID || target.role === 'system' || target.role === 'owner') {
		return false;
	}
	return true;
}
