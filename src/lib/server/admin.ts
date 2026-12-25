/**
 * @module server/admin
 * @description Opérations d'administration (utilisateurs, bannissement, quotas, modération des posts/stories).
 */

import { error } from '@sveltejs/kit';
import { db, client } from '#lib/server/db/index.ts';
import { user, posts, comments, instances, stories } from '#lib/server/db/schema/index.ts';
import { eq, ne, or, sql, count, lt, and, asc, type SQL } from 'drizzle-orm';
import { deleteMediaFiles } from '#lib/server/media/index.ts';
import { canSeePost } from '#lib/server/posts/index.ts';
import { canSeeStory } from '#lib/server/stories/index.ts';
import { auth } from '#lib/server/auth.ts';
import {
	canAccessAdminConsole,
	canChangeUserRole,
	canManageCriticalAdmin,
	canManageTargetUser,
	isOwner,
	type RoleSubject
} from '#lib/permissions/roles.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import {
	notifyRecoAuthorUnlisted,
	purgeUserFromAllRecoServers,
	syncUserPublicPostsToReco
} from '#lib/server/reco/index.ts';
import type { CursorData } from '#lib/server/cursor.ts';

export const SYSTEM_USER_ID = 'server-system-user';
export const SYSTEM_USER_USERNAME = 'serveur';

/**
 * Garantit l'existence de l'utilisateur système "Le serveur" en base de données.
 */
export async function ensureSystemUser() {
	const existing = await db.query.user.findFirst({
		where: or(eq(user.id, SYSTEM_USER_ID), eq(user.username, SYSTEM_USER_USERNAME))
	});
	let systemUser = existing;
	if (!systemUser) {
		const [created] = await db
			.insert(user)
			.values({
				id: SYSTEM_USER_ID,
				name: 'Le serveur',
				username: SYSTEM_USER_USERNAME,
				email: 'server@system.local',
				role: 'system',
				bio: 'Compte officiel des annonces et informations système du serveur.'
			})
			.onConflictDoUpdate({
				target: user.id,
				set: {
					name: 'Le serveur',
					username: SYSTEM_USER_USERNAME,
					role: 'system'
				}
			})
			.returning();
		systemUser = created;
	} else if (systemUser.role !== 'system') {
		// Migration automatique des instances existantes où @serveur avait role='admin'
		const [updated] = await db
			.update(user)
			.set({ role: 'system' })
			.where(eq(user.id, systemUser.id))
			.returning();
		systemUser = updated ?? systemUser;
	}

	// Aligner les posts système existants avec le compte serveur
	await db
		.update(posts)
		.set({ authorId: SYSTEM_USER_ID })
		.where(and(eq(posts.isSystem, true), sql`${posts.authorId} != ${SYSTEM_USER_ID}`))
		.catch(() => {});

	return systemUser;
}

/**
 * Migration douce : sur une instance existante sans `owner`, promeut automatiquement
 * le plus ancien compte `admin` humain en `owner`.
 */
export async function ensureOwnerExists(): Promise<void> {
	const [existingOwner] = await db
		.select({ id: user.id })
		.from(user)
		.where(and(eq(user.role, 'owner'), eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID)))
		.limit(1);

	if (existingOwner) return;

	const [oldestAdmin] = await db
		.select({ id: user.id })
		.from(user)
		.where(and(eq(user.role, 'admin'), eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID)))
		.orderBy(asc(user.createdAt))
		.limit(1);

	if (oldestAdmin) {
		await db.update(user).set({ role: 'owner' }).where(eq(user.id, oldestAdmin.id));
	}
}

/**
 * Vérifie que l'utilisateur dispose d'un accès à la console d'administration (`owner` ou `admin`).
 */
export function assertAdmin(
	currentUser?: { id: string; role?: string | null; isBanned?: boolean | null } | null
): asserts currentUser is { id: string; role: 'owner' | 'admin'; isBanned?: false | null } {
	if (!canAccessAdminConsole(currentUser)) {
		throw error(403, 'Accès interdit : privilèges administrateur requis.');
	}
}

/**
 * Vérifie que l'utilisateur est propriétaire (`owner`) de l'instance pour les opérations critiques.
 */
export function assertOwner(
	currentUser?: { id: string; role?: string | null; isBanned?: boolean | null } | null
): asserts currentUser is { id: string; role: 'owner'; isBanned?: false | null } {
	if (!canManageCriticalAdmin(currentUser)) {
		throw error(403, 'Accès interdit : privilèges propriétaire requis.');
	}
}

/**
 * Fetch all human local users with their inviter details for the admin console.
 */
export async function getAdminUsers() {
	return db.query.user.findMany({
		where: and(eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID), ne(user.role, 'system')),
		with: {
			inviter: {
				columns: { username: true }
			}
		},
		orderBy: (users, { desc }) => [desc(users.createdAt)]
	});
}

/**
 * Toggle or set ban status of a user, enforcing role hierarchy.
 */
export async function toggleUserBan(actor: RoleSubject, targetUserId: string, isBanned?: boolean) {
	if (actor.id === targetUserId) {
		throw new Error('Impossible de modifier le statut de ban de son propre compte.');
	}

	const targetUser = await db.query.user.findFirst({
		where: eq(user.id, targetUserId)
	});

	if (!targetUser) throw new Error('Utilisateur introuvable.');
	if (!canManageTargetUser(actor, targetUser)) {
		throw error(403, 'Permissions insuffisantes pour modifier ce compte.');
	}

	const newBanStatus = typeof isBanned === 'boolean' ? isBanned : !targetUser.isBanned;

	await db.update(user).set({ isBanned: newBanStatus }).where(eq(user.id, targetUserId));

	// Si l'utilisateur est banni, on le notifie immédiatement en temps réel via son canal SSE et on le retire des moteurs de reco
	if (newBanStatus) {
		const channelName = `events_user_${targetUserId.replace(/-/g, '_')}`;
		const banPayload = JSON.stringify({
			type: 'user_banned',
			data: { userId: targetUserId }
		});
		await client.notify(channelName, banPayload).catch(() => {});
		if (targetUser.username) {
			void notifyRecoAuthorUnlisted(targetUser.username).catch(() => {});
		}
		void purgeUserFromAllRecoServers(targetUserId).catch(() => {});
	} else {
		void syncUserPublicPostsToReco(targetUserId).catch(() => {});
	}

	return { success: true, userId: targetUserId, isBanned: newBanStatus };
}

/**
 * Update user role (owner only: promote to co-admin or revoke to user).
 */
export async function updateUserRole(actor: RoleSubject, targetUserId: string, role: string) {
	assertOwner(actor);
	if (role !== 'admin' && role !== 'user') {
		throw new Error('Rôle non valide.');
	}

	const targetUser = await db.query.user.findFirst({
		where: eq(user.id, targetUserId),
		columns: { id: true, role: true }
	});
	if (!targetUser) throw new Error('Utilisateur introuvable.');
	if (!canChangeUserRole(actor, targetUser)) {
		throw error(403, 'Impossible de modifier le rôle de ce compte.');
	}

	await db.update(user).set({ role }).where(eq(user.id, targetUserId));
	return { success: true, userId: targetUserId, role };
}

/**
 * Update user storage quota in bytes, enforcing role hierarchy.
 */
export async function updateUserQuota(
	actor: RoleSubject,
	targetUserId: string,
	quotaBytes: number
) {
	if (!Number.isFinite(quotaBytes) || quotaBytes < 0) {
		throw new Error('Le quota de stockage ne peut pas être négatif.');
	}

	if (actor.id === targetUserId) {
		if (!isOwner(actor.role)) {
			throw error(403, 'Seul le propriétaire peut modifier son propre quota.');
		}
	} else {
		const targetUser = await db.query.user.findFirst({
			where: eq(user.id, targetUserId),
			columns: { id: true, role: true }
		});
		if (!targetUser) throw new Error('Utilisateur introuvable.');
		if (!canManageTargetUser(actor, targetUser)) {
			throw error(403, 'Permissions insuffisantes pour modifier le quota de ce compte.');
		}
	}

	await db.update(user).set({ storageQuotaBytes: quotaBytes }).where(eq(user.id, targetUserId));
	return { success: true, userId: targetUserId, storageQuotaBytes: quotaBytes };
}

/**
 * Update a user's display name, enforcing role hierarchy.
 */
export async function updateUserNameByAdmin(
	actor: RoleSubject,
	targetUserId: string,
	newName: string
) {
	const cleanName = newName.trim();
	if (!cleanName) throw new Error('Le nom ne peut pas être vide.');

	if (actor.id !== targetUserId) {
		const targetUser = await db.query.user.findFirst({
			where: eq(user.id, targetUserId),
			columns: { id: true, role: true }
		});
		if (!targetUser) throw new Error('Utilisateur introuvable.');
		if (!canManageTargetUser(actor, targetUser)) {
			throw error(403, 'Permissions insuffisantes pour modifier ce compte.');
		}
	}

	await db.update(user).set({ name: cleanName }).where(eq(user.id, targetUserId));
	return { success: true, userId: targetUserId, name: cleanName };
}

/**
 * Add invitation keys quota to a user, enforcing role hierarchy.
 */
export async function addInvitesToUser(
	actor: RoleSubject,
	targetUserId: string,
	amount: number = 5
) {
	const safeAmount = Math.trunc(amount);
	if (!Number.isFinite(safeAmount) || safeAmount < 1 || safeAmount > 100) {
		throw new Error("Le nombre de clés d'invitation doit être compris entre 1 et 100.");
	}

	if (actor.id === targetUserId) {
		if (!isOwner(actor.role)) {
			throw error(403, "Seul le propriétaire peut modifier son propre quota d'invitations.");
		}
	} else {
		const targetUser = await db.query.user.findFirst({
			where: eq(user.id, targetUserId),
			columns: { id: true, role: true }
		});
		if (!targetUser) throw new Error('Utilisateur introuvable.');
		if (!canManageTargetUser(actor, targetUser)) {
			throw error(403, 'Permissions insuffisantes pour modifier les invitations de ce compte.');
		}
	}

	await db
		.update(user)
		.set({ maxInvites: sql`${user.maxInvites} + ${safeAmount}` })
		.where(eq(user.id, targetUserId));

	return { success: true, userId: targetUserId, added: safeAmount };
}

/**
 * Retrieve global server statistics.
 */
export async function getAdminStats() {
	const [usersCount] = await db
		.select({ count: count() })
		.from(user)
		.where(and(eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID), ne(user.role, 'system')));
	const [postsCount] = await db.select({ count: count() }).from(posts);
	const [commentsCount] = await db
		.select({ count: count() })
		.from(comments)
		.where(sql`${comments.content} != '[deleted]'`);
	const [instancesCount] = await db.select({ count: count() }).from(instances);
	const [storiesCount] = await db.select({ count: count() }).from(stories);

	return {
		totalUsers: Number(usersCount?.count || 0),
		totalPosts: Number(postsCount?.count || 0),
		totalComments: Number(commentsCount?.count || 0),
		totalInstances: Number(instancesCount?.count || 0),
		totalStories: Number(storiesCount?.count || 0)
	};
}

/**
 * Retrieve posts with cursor pagination and view permission check for admin view.
 */
export async function getAdminPosts(options?: {
	limit?: number;
	cursor?: CursorData | null;
	adminUserId?: string;
}) {
	const limit = options?.limit ?? 25;
	const conditions: (SQL | undefined)[] = [];

	if (options?.cursor && options.cursor.lastValue) {
		const cursorDate = new Date(options.cursor.lastValue as string);
		if (!Number.isNaN(cursorDate.getTime())) {
			conditions.push(lt(posts.createdAt, cursorDate));
		}
	}

	const adminId = options?.adminUserId;
	const where = conditions.length > 0 ? and(...conditions) : undefined;

	const dbPosts = await db.query.posts.findMany({
		where,
		with: {
			author: {
				columns: { id: true, username: true, name: true, image: true }
			}
		},
		extras: {
			canView: adminId
				? sql<boolean>`CASE WHEN (${canSeePost(adminId)}) THEN true ELSE false END`.as('can_view')
				: sql<boolean>`true`.as('can_view')
		},
		orderBy: (postsTable, { desc }) => [desc(postsTable.createdAt)],
		limit
	});

	let nextCursor: CursorData | null = null;
	if (dbPosts.length === limit) {
		const last = dbPosts[dbPosts.length - 1];
		nextCursor = {
			type: 'chrono',
			lastValue: last.createdAt.toISOString(),
			lastId: last.id
		};
	}

	return {
		posts: dbPosts.map((p) => {
			const canView = Boolean(p.canView);
			const basePost = {
				...p,
				content: canView ? p.content : null,
				mediaUrls: canView ? p.mediaUrls : []
			};
			if (p.isSystem) {
				return {
					...basePost,
					author: {
						id: p.author?.id ?? '',
						username: 'serveur',
						name: 'Le serveur',
						image: null
					}
				};
			}
			return basePost;
		}),
		nextCursor
	};
}

/**
 * Retrieve stories with cursor pagination and view permission check for admin view.
 */
export async function getAdminStories(options?: {
	limit?: number;
	cursor?: CursorData | null;
	adminUserId?: string;
}) {
	const limit = options?.limit ?? 25;
	const conditions: (SQL | undefined)[] = [];

	if (options?.cursor && options.cursor.lastValue) {
		const cursorDate = new Date(options.cursor.lastValue as string);
		if (!Number.isNaN(cursorDate.getTime())) {
			conditions.push(lt(stories.createdAt, cursorDate));
		}
	}

	const adminId = options?.adminUserId;
	const where = conditions.length > 0 ? and(...conditions) : undefined;

	const dbStories = await db.query.stories.findMany({
		where,
		with: {
			author: {
				columns: { id: true, username: true, name: true, image: true }
			}
		},
		extras: {
			canView: adminId
				? sql<boolean>`CASE 
					WHEN ${stories.authorId} = ${adminId} THEN true
					WHEN ${stories.expiresAt} <= NOW() THEN false
					WHEN (${canSeeStory(adminId)}) THEN true 
					ELSE false 
				END`.as('can_view')
				: sql<boolean>`false`.as('can_view')
		},
		orderBy: (storiesTable, { desc }) => [desc(storiesTable.createdAt)],
		limit
	});

	let nextCursor: CursorData | null = null;
	if (dbStories.length === limit) {
		const last = dbStories[dbStories.length - 1];
		nextCursor = {
			type: 'chrono',
			lastValue: last.createdAt.toISOString(),
			lastId: last.id
		};
	}

	return {
		stories: dbStories.map((s) => {
			const canView = Boolean(s.canView);
			return {
				...s,
				mediaUrl: canView ? s.mediaUrl : '',
				caption: canView ? s.caption : null
			};
		}),
		nextCursor
	};
}

/**
 * Delete a post by admin and clean up associated media on disk.
 */
export async function deletePostByAdmin(adminUserId: string, postId: string) {
	const { deletePostById } = await import('#lib/server/posts/interactions.ts');
	const res = await deletePostById({
		postId,
		actorId: adminUserId,
		isAdmin: true
	});
	if (!res.ok) {
		throw new Error(res.status === 404 ? 'Publication introuvable.' : res.error);
	}

	return { success: true, deletedPostId: postId };
}

/**
 * Delete a story by admin and clean up associated media on disk (including video posters).
 */
export async function deleteStoryByAdmin(adminUserId: string, storyId: string) {
	const existing = await db.query.stories.findFirst({
		where: eq(stories.id, storyId)
	});

	if (!existing) {
		throw new Error('Story introuvable.');
	}

	await db.delete(stories).where(eq(stories.id, storyId));

	if (existing.mediaUrl) {
		await deleteMediaFiles([
			{
				type: existing.mediaType === 'video' ? 'video' : 'image',
				content: existing.mediaUrl
			}
		]);
	}

	return { success: true, deletedStoryId: storyId };
}

/**
 * Archive a story by admin: expires it immediately (if active) and marks it as archived,
 * moving it from the public feed to the author's media archive.
 */
export async function archiveStoryByAdmin(adminUserId: string, storyId: string) {
	const existing = await db.query.stories.findFirst({
		where: eq(stories.id, storyId)
	});

	if (!existing) {
		throw new Error('Story introuvable.');
	}

	const now = new Date();
	const newExpiresAt = existing.expiresAt > now ? new Date(Date.now() - 1000) : existing.expiresAt;

	await db
		.update(stories)
		.set({
			isArchived: true,
			expiresAt: newExpiresAt
		})
		.where(eq(stories.id, storyId));

	return { success: true, archivedStoryId: storyId };
}

/**
 * Retourne la répartition des rôles (owner / admin / user) parmi les comptes locaux humains de l'instance.
 */
export async function getAdminRoleDistribution(): Promise<{
	owner: number;
	admin: number;
	user: number;
}> {
	const [ownerCountRes, adminCountRes, userCountRes] = await Promise.all([
		db
			.select({ count: count() })
			.from(user)
			.where(and(eq(user.role, 'owner'), eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID))),
		db
			.select({ count: count() })
			.from(user)
			.where(and(eq(user.role, 'admin'), eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID))),
		db
			.select({ count: count() })
			.from(user)
			.where(and(eq(user.role, 'user'), eq(user.isRemote, false), ne(user.id, SYSTEM_USER_ID)))
	]);

	return {
		owner: ownerCountRes[0]?.count ?? 0,
		admin: adminCountRes[0]?.count ?? 0,
		user: userCountRes[0]?.count ?? 0
	};
}

/**
 * Retourne la taille totale (en octets) de la base PostgreSQL courante.
 */
export async function getDatabaseSizeBytes(): Promise<number> {
	try {
		const [res] = await db.execute<{ size: string }>(
			sql`SELECT pg_database_size(current_database())::text as size`
		);
		return parseInt(res?.size || '0', 10);
	} catch (e) {
		console.warn('Impossible de lire la taille BDD pg_database_size:', e);
		return 0;
	}
}

/**
 * Crée le tout premier compte administrateur lors de l'initialisation de l'instance (`/admin-setup`).
 */
export async function createInitialAdminUser(params: {
	email: string;
	password: string;
	username: string;
	headers: Headers;
}): Promise<{ ok: true } | { ok: false; status: 500; message: string }> {
	const { email, password, username, headers } = params;

	const newUser = await auth.api.signUpEmail({
		body: { email, password, name: username },
		headers
	});

	if (!newUser || !newUser.user) {
		return { ok: false, status: 500, message: 'Erreur interne lors de la création.' };
	}

	const settings = await getInstanceSettings();
	const defaultPrivacy = settings.privacySettings;

	await db
		.update(user)
		.set({
			role: 'owner',
			username,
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

	return { ok: true };
}

export * from './admin/seeding';
