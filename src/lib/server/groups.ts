/**
 * @module server/groups
 * @description CRUD des groupes d'audience personnalisés et gestion de leurs membres.
 */

import { db } from '#lib/server/db/index.ts';
import {
	userGroups,
	userGroupMembers,
	posts,
	stories,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import {
	deliverPostDeleteToRemoteFollowers,
	deliverPostUpsertToRemoteFollowers,
	getRemoteGroupRecipientsByDomain
} from '#lib/server/federation/postDelivery.ts';
import {
	deliverStoryDeleteToRemoteFollowers,
	deliverStoryUpsertToRemoteFollowers
} from '#lib/server/federation/storyDelivery.ts';
import type { UserGroup } from '#lib/types/index.ts';

export interface CreateGroupInput {
	ownerId: string;
	name: string;
	color?: string;
	icon?: string | null;
}

export interface UpdateGroupInput {
	groupId: string;
	ownerId: string;
	name: string;
	color?: string;
	icon?: string | null;
}

/**
 * Récupère tous les groupes d'audience créés par un utilisateur.
 */
export async function getUserGroups(ownerId: string) {
	return db.query.userGroups.findMany({
		where: eq(userGroups.ownerId, ownerId),
		orderBy: (groups, { asc }) => [asc(groups.name)]
	});
}

/**
 * Récupère les groupes d'un utilisateur accompagnés de leur nombre de membres, triés par création.
 */
export async function getUserGroupsWithCounts(ownerId: string): Promise<UserGroup[]> {
	return db
		.select({
			id: userGroups.id,
			name: userGroups.name,
			icon: userGroups.icon,
			color: userGroups.color,
			membersCount: sql<number>`count(${userGroupMembers.userId})::int`
		})
		.from(userGroups)
		.leftJoin(userGroupMembers, eq(userGroups.id, userGroupMembers.groupId))
		.where(eq(userGroups.ownerId, ownerId))
		.groupBy(userGroups.id)
		.orderBy(userGroups.createdAt);
}

/**
 * Récupère un groupe spécifique appartenant à l'utilisateur.
 */
export async function getUserGroupById(groupId: string, ownerId: string) {
	return db.query.userGroups.findFirst({
		where: and(eq(userGroups.id, groupId), eq(userGroups.ownerId, ownerId))
	});
}

/**
 * Crée un nouveau groupe personnalisé.
 */
export async function createUserGroup(input: CreateGroupInput) {
	const name = input.name.trim();
	if (!name) throw new Error('Le nom du groupe est requis');
	if (name.length > 50) throw new Error('Nom trop long (50 caractères max)');

	const [created] = await db
		.insert(userGroups)
		.values({
			ownerId: input.ownerId,
			name,
			color: input.color || '#10b981',
			icon: input.icon && input.icon !== 'none' ? input.icon : null
		})
		.returning();

	return created;
}

/**
 * Met à jour un groupe existant.
 */
export async function updateUserGroup(input: UpdateGroupInput) {
	const name = input.name.trim();
	if (!name) throw new Error('Le nom du groupe est requis');
	if (name.length > 50) throw new Error('Nom trop long (50 caractères max)');

	const [updated] = await db
		.update(userGroups)
		.set({
			name,
			color: input.color || '#10b981',
			icon: input.icon && input.icon !== 'none' ? input.icon : null
		})
		.where(and(eq(userGroups.id, input.groupId), eq(userGroups.ownerId, input.ownerId)))
		.returning();

	if (!updated) {
		throw new Error('Groupe introuvable ou non autorisé');
	}

	return updated;
}

/**
 * Synchronise la visibilité des posts et stories actives d'un groupe vers un domaine distant
 * après l'ajout ou le retrait d'un membre distant.
 */
async function syncFederatedGroupAccessForDomain(
	groupId: string,
	ownerId: string,
	targetDomain: string
): Promise<void> {
	const now = new Date();
	const [recipientsByDomain, groupPosts, activeGroupStories] = await Promise.all([
		getRemoteGroupRecipientsByDomain(groupId),
		db
			.select({ id: posts.id })
			.from(posts)
			.where(
				and(
					eq(posts.authorId, ownerId),
					eq(posts.groupId, groupId),
					eq(posts.visibility, 'group'),
					isNull(posts.sourceDomain)
				)
			)
			.orderBy(desc(posts.createdAt))
			.limit(50),
		db
			.select({ id: stories.id })
			.from(stories)
			.where(
				and(
					eq(stories.authorId, ownerId),
					eq(stories.groupId, groupId),
					eq(stories.visibility, 'group'),
					isNull(stories.sourceDomain),
					gt(stories.expiresAt, now)
				)
			)
	]);

	const remainingRecipients = recipientsByDomain.get(targetDomain) ?? [];

	if (remainingRecipients.length > 0) {
		await Promise.all([
			...groupPosts.map((p) => deliverPostUpsertToRemoteFollowers(p.id).catch(() => {})),
			...activeGroupStories.map((s) => deliverStoryUpsertToRemoteFollowers(s.id).catch(() => {}))
		]);
	} else {
		await Promise.all([
			...groupPosts.map((p) =>
				deliverPostDeleteToRemoteFollowers({
					postId: p.id,
					authorId: ownerId,
					extraTargetDomains: [targetDomain]
				}).catch(() => {})
			),
			...activeGroupStories.map((s) =>
				deliverStoryDeleteToRemoteFollowers({
					storyId: s.id,
					authorId: ownerId,
					extraTargetDomains: [targetDomain]
				}).catch(() => {})
			)
		]);
	}
}

/**
 * Supprime un groupe en basculant au préalable les publications et stories associées en visibilité privée,
 * et révoque les copies déjà livrées aux instances distantes.
 */
export async function deleteUserGroup(groupId: string, ownerId: string) {
	const now = new Date();
	const [recipientsByDomain, groupPosts, activeGroupStories] = await Promise.all([
		getRemoteGroupRecipientsByDomain(groupId),
		db
			.select({ id: posts.id })
			.from(posts)
			.where(
				and(
					eq(posts.authorId, ownerId),
					eq(posts.groupId, groupId),
					eq(posts.visibility, 'group'),
					isNull(posts.sourceDomain)
				)
			),
		db
			.select({ id: stories.id })
			.from(stories)
			.where(
				and(
					eq(stories.authorId, ownerId),
					eq(stories.groupId, groupId),
					eq(stories.visibility, 'group'),
					isNull(stories.sourceDomain),
					gt(stories.expiresAt, now)
				)
			)
	]);
	const affectedDomains = Array.from(recipientsByDomain.keys());

	// 1. Bascule sécurisée des posts et stories associés en privé
	await db
		.update(posts)
		.set({ visibility: 'private', groupId: null })
		.where(and(eq(posts.authorId, ownerId), eq(posts.groupId, groupId)));

	await db
		.update(stories)
		.set({ visibility: 'private', groupId: null })
		.where(and(eq(stories.authorId, ownerId), eq(stories.groupId, groupId)));

	// 2. Suppression du groupe (cascade vers userGroupMembers)
	const [deleted] = await db
		.delete(userGroups)
		.where(and(eq(userGroups.id, groupId), eq(userGroups.ownerId, ownerId)))
		.returning();

	if (!deleted) {
		throw new Error('Groupe introuvable ou non autorisé');
	}

	if (affectedDomains.length > 0) {
		void Promise.all([
			...groupPosts.map((p) =>
				deliverPostDeleteToRemoteFollowers({
					postId: p.id,
					authorId: ownerId,
					extraTargetDomains: affectedDomains
				}).catch(() => {})
			),
			...activeGroupStories.map((s) =>
				deliverStoryDeleteToRemoteFollowers({
					storyId: s.id,
					authorId: ownerId,
					extraTargetDomains: affectedDomains
				}).catch(() => {})
			)
		]);
	}

	return deleted;
}

/**
 * Récupère les IDs des groupes du propriétaire dans lesquels se trouve l'utilisateur cible.
 */
export async function getUserGroupMemberships(
	ownerId: string,
	targetUserId: string
): Promise<string[]> {
	const memberships = await db
		.select({ groupId: userGroupMembers.groupId })
		.from(userGroupMembers)
		.innerJoin(userGroups, eq(userGroups.id, userGroupMembers.groupId))
		.where(and(eq(userGroups.ownerId, ownerId), eq(userGroupMembers.userId, targetUserId)));

	return memberships.map((m) => m.groupId);
}

/**
 * Ajoute un membre à un groupe et synchronise l'accès fédéré si l'utilisateur est distant.
 */
export async function addGroupMember(groupId: string, ownerId: string, targetUserId: string) {
	const group = await getUserGroupById(groupId, ownerId);
	if (!group) {
		throw new Error('Groupe introuvable ou non autorisé');
	}

	await db.insert(userGroupMembers).values({ groupId, userId: targetUserId }).onConflictDoNothing();

	const [targetUser] = await db
		.select({ isRemote: userTable.isRemote, homeDomain: userTable.homeDomain })
		.from(userTable)
		.where(eq(userTable.id, targetUserId))
		.limit(1);

	if (targetUser?.isRemote && targetUser.homeDomain) {
		void syncFederatedGroupAccessForDomain(groupId, ownerId, targetUser.homeDomain).catch((err) => {
			console.warn('[Groups] Erreur synchro fédérée (ajout membre) :', err);
		});
	}
}

/**
 * Retire un membre d'un groupe et révoque ses accès fédérés si l'utilisateur est distant.
 */
export async function removeGroupMember(groupId: string, ownerId: string, targetUserId: string) {
	const group = await getUserGroupById(groupId, ownerId);
	if (!group) {
		throw new Error('Groupe introuvable ou non autorisé');
	}

	const [targetUser] = await db
		.select({ isRemote: userTable.isRemote, homeDomain: userTable.homeDomain })
		.from(userTable)
		.where(eq(userTable.id, targetUserId))
		.limit(1);

	await db
		.delete(userGroupMembers)
		.where(and(eq(userGroupMembers.groupId, groupId), eq(userGroupMembers.userId, targetUserId)));

	if (targetUser?.isRemote && targetUser.homeDomain) {
		void syncFederatedGroupAccessForDomain(groupId, ownerId, targetUser.homeDomain).catch((err) => {
			console.warn('[Groups] Erreur révocation fédérée (retrait membre) :', err);
		});
	}
}
