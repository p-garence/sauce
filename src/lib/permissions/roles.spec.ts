import { describe, expect, it } from 'vitest';
import {
	SYSTEM_ACCOUNT_ID,
	canAccessAdminConsole,
	canChangeUserRole,
	canManageCriticalAdmin,
	canManageTargetUser,
	isAdminOrOwner,
	isOwner,
	isSystemRole
} from './roles.ts';

describe('permissions/roles', () => {
	const owner = { id: 'owner-1', role: 'owner', isBanned: false };
	const otherOwner = { id: 'owner-2', role: 'owner', isBanned: false };
	const admin = { id: 'admin-1', role: 'admin', isBanned: false };
	const otherAdmin = { id: 'admin-2', role: 'admin', isBanned: false };
	const member = { id: 'user-1', role: 'user', isBanned: false };
	const systemAccount = { id: SYSTEM_ACCOUNT_ID, role: 'system', isBanned: false };
	const bannedAdmin = { id: 'admin-banned', role: 'admin', isBanned: true };

	it('identifie correctement owner, admin, user et system', () => {
		expect(isOwner(owner.role)).toBe(true);
		expect(isOwner(admin.role)).toBe(false);
		expect(isAdminOrOwner(owner.role)).toBe(true);
		expect(isAdminOrOwner(admin.role)).toBe(true);
		expect(isAdminOrOwner(member.role)).toBe(false);
		expect(isAdminOrOwner(systemAccount.role)).toBe(false);
		expect(isSystemRole(systemAccount.role)).toBe(true);
	});

	it('contrôle l’accès à la console admin et aux fonctions critiques', () => {
		expect(canAccessAdminConsole(owner)).toBe(true);
		expect(canAccessAdminConsole(admin)).toBe(true);
		expect(canAccessAdminConsole(member)).toBe(false);
		expect(canAccessAdminConsole(systemAccount)).toBe(false);
		expect(canAccessAdminConsole(bannedAdmin)).toBe(false);

		expect(canManageCriticalAdmin(owner)).toBe(true);
		expect(canManageCriticalAdmin(admin)).toBe(false);
		expect(canManageCriticalAdmin(member)).toBe(false);
		expect(canManageCriticalAdmin(systemAccount)).toBe(false);
		expect(canManageCriticalAdmin({ ...owner, isBanned: true })).toBe(false);
	});

	it('applique la hiérarchie pour la gestion des comptes cibles', () => {
		// Owner peut gérer admin et user, jamais soi-même, un autre owner ou system
		expect(canManageTargetUser(owner, admin)).toBe(true);
		expect(canManageTargetUser(owner, member)).toBe(true);
		expect(canManageTargetUser(owner, owner)).toBe(false);
		expect(canManageTargetUser(owner, otherOwner)).toBe(false);
		expect(canManageTargetUser(owner, systemAccount)).toBe(false);

		// Co-admin peut gérer uniquement user, jamais owner, un autre admin, soi-même ou system
		expect(canManageTargetUser(admin, member)).toBe(true);
		expect(canManageTargetUser(admin, owner)).toBe(false);
		expect(canManageTargetUser(admin, otherAdmin)).toBe(false);
		expect(canManageTargetUser(admin, admin)).toBe(false);
		expect(canManageTargetUser(admin, systemAccount)).toBe(false);

		// Membre ou admin banni ne peut gérer personne
		expect(canManageTargetUser(member, member)).toBe(false);
		expect(canManageTargetUser(bannedAdmin, member)).toBe(false);
	});

	it('réserve la nomination/révocation de rôle admin au propriétaire uniquement', () => {
		expect(canChangeUserRole(owner, member)).toBe(true);
		expect(canChangeUserRole(owner, admin)).toBe(true);
		expect(canChangeUserRole(owner, owner)).toBe(false);
		expect(canChangeUserRole(owner, otherOwner)).toBe(false);
		expect(canChangeUserRole(owner, systemAccount)).toBe(false);

		expect(canChangeUserRole(admin, member)).toBe(false);
		expect(canChangeUserRole(admin, otherAdmin)).toBe(false);
		expect(canChangeUserRole(member, member)).toBe(false);
	});
});
