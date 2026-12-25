/**
 * @module server/users
 * @description Accès base de données et logique métier pour les utilisateurs (recherche, consultation, mise à jour de profil, onboarding).
 */

import { db } from '#lib/server/db/index.ts';
import {
	user as userTable,
	follows,
	userGroups,
	userGroupMembers,
	userFeeds,
	inviteKeys
} from '#lib/server/db/schema/index.ts';
import { and, eq, or, ilike, isNull, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import { auth } from '#lib/server/auth.ts';
import type {
	DefaultFeedConfig,
	FeedSortMode,
	FeedSource,
	FeedTimeWindow,
	User,
	UserGroup,
	UserSearchResult
} from '#lib/types/index.ts';
import type { CursorData } from './cursor';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { notBlockedSql } from '#lib/server/permissions/index.ts';
import { parseFederatedHandle } from '#lib/server/federation/helpers.ts';
import { deleteMediaFiles } from '#lib/server/media/index.ts';
import { sendFederatedActorUpdate } from '#lib/server/federation/index.ts';
import {
	getServerRequestLocale,
	resolveRecipientLocale,
	tServer
} from '#lib/server/i18nContext.ts';

function localizeDefaultGroupName(
	name: string,
	locale: ReturnType<typeof resolveRecipientLocale>
): string {
	if (locale !== 'fr' && name === 'Amis proches') {
		return tServer(locale, 'server.defaults.closeFriends');
	}
	return name;
}

function localizeDefaultFeedName(
	name: string,
	locale: ReturnType<typeof resolveRecipientLocale>
): string {
	if (locale !== 'fr' && name === 'Chronologique') {
		return tServer(locale, 'server.defaults.chronological');
	}
	return name;
}

/**
 * Recherche ou liste les utilisateurs du réseau (locaux et distants publics) avec score relationnel
 * et pagination par curseur.
 */
export async function searchOrGetNetworkUsers(
	currentUserId: string,
	query: string,
	limitCount?: number,
	cursor?: CursorData | null,
	excludeIds: string[] = []
): Promise<{ users: UserSearchResult[]; nextCursor: CursorData | null }> {
	const settings = await getInstanceSettings();
	const safeLimit = limitCount ?? settings.performanceSettings.usersPerPage;
	// Définitions SQL strictes pour savoir qui est qui
	const isFollowingSql = sql`EXISTS(SELECT 1 FROM ${follows} f WHERE f.follower_id = ${currentUserId} AND f.following_id = ${userTable.id} AND f.status = 'accepted')`;
	const isFollowerSql = sql`EXISTS(SELECT 1 FROM ${follows} f WHERE f.follower_id = ${userTable.id} AND f.following_id = ${currentUserId} AND f.status = 'accepted')`;

	// Utilisé pour trier : 2 = Je le suis, 1 = Il me suit (mais je ne le suis pas), 0 = Autres
	const networkScore = sql<number>`
        CASE 
            WHEN ${isFollowingSql} THEN 2 
            WHEN ${isFollowerSql} THEN 1 
            ELSE 0 
        END
    `;

	const baseQuery = db
		.select({
			id: userTable.id,
			username: userTable.username,
			name: userTable.name,
			image: userTable.image,
			is_following: isFollowingSql.as('is_following'),
			is_follower: isFollowerSql.as('is_follower')
		})
		.from(userTable);

	// On exclut toujours soi-même, le compte système ("Le serveur"), les comptes bannis et les utilisateurs bloqués (bidirectionnel)
	const conditions: SQL[] = [
		ne(userTable.id, currentUserId),
		ne(userTable.id, 'server-system-user'),
		eq(userTable.isBanned, false),
		notBlockedSql(currentUserId, userTable.id)
	];

	// Pour les profils distants privés, ne les afficher que s'il existe déjà un abonnement accepté
	// ou si la recherche cible explicitement leur handle complet (@pseudo@domaine.tld)
	const exactHandle = parseFederatedHandle(query)?.fullHandle ?? null;
	conditions.push(
		exactHandle
			? sql`(${userTable.isRemote} = false OR COALESCE((${userTable.profileVisibility}->>'isPublicProfile')::boolean, true) = true OR ${isFollowingSql} OR ${isFollowerSql} OR lower(${userTable.username}) = ${exactHandle.toLowerCase()})`
			: sql`(${userTable.isRemote} = false OR COALESCE((${userTable.profileVisibility}->>'isPublicProfile')::boolean, true) = true OR ${isFollowingSql} OR ${isFollowerSql})`
	);

	const validExcludeIds = excludeIds.filter((id) => Boolean(id && id.trim()));
	if (validExcludeIds.length > 0) {
		conditions.push(notInArray(userTable.id, validExcludeIds));
	}

	const cleanedQuery = exactHandle ?? query.trim();
	if (cleanedQuery !== '') {
		const searchPattern = `%${cleanedQuery}%`;
		conditions.push(
			or(ilike(userTable.username, searchPattern), ilike(userTable.name, searchPattern)) as SQL // Rassurer TypeScript
		);
	}

	// GESTION DU CURSEUR COMPLEXE (Réseau + Ordre Alphabétique)
	if (cursor && cursor.lastValue) {
		const parts = String(cursor.lastValue).split(':');
		const lastScore = parseInt(parts[0], 10);
		const lastUsername = parts.slice(1).join(':');

		if (!Number.isNaN(lastScore)) {
			conditions.push(
				or(
					sql`${networkScore} < ${lastScore}`,
					and(sql`${networkScore} = ${lastScore}`, sql`${userTable.username} > ${lastUsername}`)
				) as SQL // Rassurer TypeScript
			);
		}
	}

	const fetchedUsers = await baseQuery
		.where(and(...conditions))
		.orderBy(sql`${networkScore} DESC`, userTable.username)
		.limit(safeLimit);

	// GÉNÉRATION DU NOUVEAU CURSEUR
	let nextCursor: CursorData | null = null;
	if (fetchedUsers.length === safeLimit) {
		const lastUser = fetchedUsers[fetchedUsers.length - 1];

		let score = 0;
		if (lastUser.is_following) score = 2;
		else if (lastUser.is_follower) score = 1;

		const safeUsername = lastUser.username || lastUser.id;

		nextCursor = {
			type: 'network_alpha',
			lastValue: `${score}:${safeUsername}`, // ex: "2:marcel"
			lastId: lastUser.id
		};
	}

	// MAPPING FRONTEND
	const formattedUsers: UserSearchResult[] = fetchedUsers.map((u) => ({
		id: u.id,
		username: u.username || '',
		name: u.name || null,
		image: u.image || null,
		is_following: Boolean(u.is_following),
		is_follower: Boolean(u.is_follower)
	}));

	return { users: formattedUsers, nextCursor };
}

/**
 * Récupère un utilisateur complet par son identifiant UUID.
 */
export async function getUserById(userId: string): Promise<User | null> {
	const [found] = await db.select().from(userTable).where(eq(userTable.id, userId)).limit(1);
	return (found as User) ?? null;
}

/**
 * Récupère un utilisateur complet par son nom d'utilisateur exact (local ou fédéré `pseudo@domaine`).
 */
export async function getUserByUsername(username: string): Promise<User | null> {
	const found = await db.query.user.findFirst({
		where: eq(userTable.username, username)
	});
	return (found as User) ?? null;
}

/**
 * Recherche l'ID d'un utilisateur par son UUID local ou son `remoteActorId`.
 */
export async function findUserIdByIdOrRemoteActorId(
	idOrRemoteActorId: string
): Promise<{ id: string } | null> {
	const found = await db.query.user.findFirst({
		where: or(eq(userTable.id, idOrRemoteActorId), eq(userTable.remoteActorId, idOrRemoteActorId)),
		columns: { id: true }
	});
	return found ?? null;
}

/**
 * Recherche l'ID d'un utilisateur par son pseudo (insensible à la casse).
 */
export async function findUserIdByUsernameInsensitive(
	username: string
): Promise<{ id: string } | null> {
	const [found] = await db
		.select({ id: userTable.id })
		.from(userTable)
		.where(sql`LOWER(${userTable.username}) = LOWER(${username})`)
		.limit(1);
	return found ?? null;
}

/**
 * Vérifie si un pseudo est disponible (aucun autre compte n'utilise ce pseudo, insensible à la casse).
 */
export async function isUsernameAvailableForUser(
	requestedUsername: string,
	currentUserId: string
): Promise<boolean> {
	const existing = await findUserIdByUsernameInsensitive(requestedUsername);
	return !existing || existing.id === currentUserId;
}

export interface UpdateUserProfileInput {
	name: string;
	email: string;
	bio: string;
	safeSite: string | null;
	genre: string;
	age: string;
	contactEmail: string;
	avatarUrl: string;
	showBio: boolean;
	showSite: boolean;
	showAge: boolean;
	showGenre: boolean;
	showContactEmail: boolean;
}

/**
 * Met à jour les informations de profil public, la visibilité des champs et l'avatar
 * (avec nettoyage de l'ancien fichier local et diffusion ActorUpdate fédérée).
 */
export async function updateUserProfile(
	userId: string,
	fallbackEmail: string,
	input: UpdateUserProfileInput
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
	const [currentUser] = await db
		.select({
			profileVisibility: userTable.profileVisibility,
			image: userTable.image
		})
		.from(userTable)
		.where(eq(userTable.id, userId));

	if (
		input.avatarUrl &&
		!input.avatarUrl.startsWith('/media/') &&
		input.avatarUrl !== currentUser?.image
	) {
		return {
			ok: false,
			status: 400,
			message: tServer(getServerRequestLocale(), 'server.errors.invalidAvatarUrl')
		};
	}

	const currentVisibility = currentUser?.profileVisibility || {
		bio: true,
		site: false,
		age: false,
		genre: false,
		contactEmail: false,
		requireFollowRequest: false,
		requireMessageApproval: false,
		showFollowers: true,
		showFollowing: true
	};

	const updatedProfileVisibility = {
		...currentVisibility,
		bio: input.showBio,
		site: input.showSite,
		age: input.showAge,
		genre: input.showGenre,
		contactEmail: input.showContactEmail
	};

	const newImage = input.avatarUrl ? input.avatarUrl : null;

	if (
		currentUser?.image &&
		currentUser.image.startsWith('/media/') &&
		currentUser.image !== newImage
	) {
		await deleteMediaFiles([{ type: 'image', content: currentUser.image }]);
	}

	await db
		.update(userTable)
		.set({
			name: input.name,
			email: input.email || fallbackEmail,
			bio: input.bio || null,
			site: input.safeSite,
			genre: input.genre || null,
			contactEmail: input.contactEmail || null,
			age: input.age || null,
			profileVisibility: updatedProfileVisibility,
			image: newImage
		})
		.where(eq(userTable.id, userId));

	void sendFederatedActorUpdate(userId).catch((err) =>
		console.error('[Federation] Erreur ActorUpdate (profil):', err)
	);

	return { ok: true };
}

/**
 * S'assure que les groupes par défaut de l'instance existent pour l'utilisateur
 * puis retourne la liste complète de ses groupes avec compteur de membres.
 */
export async function ensureDefaultUserGroupsAndList(userId: string): Promise<UserGroup[]> {
	const settings = await getInstanceSettings();

	const existingGroups = await db
		.select({ id: userGroups.id })
		.from(userGroups)
		.where(eq(userGroups.ownerId, userId))
		.limit(1);

	if (existingGroups.length === 0) {
		const [u] = await db
			.select({ locale: userTable.locale })
			.from(userTable)
			.where(eq(userTable.id, userId))
			.limit(1);
		const targetLocale = resolveRecipientLocale(u?.locale, settings.generalSettings.defaultLocale);
		const defaultGroups =
			settings.contentDefaults.defaultGroups && settings.contentDefaults.defaultGroups.length > 0
				? settings.contentDefaults.defaultGroups
				: [
						{
							name: settings.contentDefaults.defaultGroupName || 'Amis proches',
							color: settings.contentDefaults.defaultGroupColor || '#10b981'
						}
					];

		await db.insert(userGroups).values(
			defaultGroups.map((g) => ({
				ownerId: userId,
				name: localizeDefaultGroupName(g.name, targetLocale),
				color: g.color || '#10b981'
			}))
		);
	}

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
		.where(eq(userGroups.ownerId, userId))
		.groupBy(userGroups.id)
		.orderBy(userGroups.createdAt);
}

export interface CompleteUserSetupInput {
	name: string;
	bio: string | null;
	avatarUrl: string | null;
	isPublicProfile: boolean;
	requireFollowRequest: boolean;
	requireMessageApproval: boolean;
	showFollowers: boolean;
	showFollowing: boolean;
}

/**
 * Finalise l'onboarding d'un utilisateur dans une transaction unique :
 * création des groupes et flux par défaut si absents, puis mise à jour du profil et `hasCompletedSetup = true`.
 */
export async function completeUserSetup(
	userId: string,
	input: CompleteUserSetupInput
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
	const [currentUser] = await db
		.select({
			profileVisibility: userTable.profileVisibility,
			hasCompletedSetup: userTable.hasCompletedSetup,
			activeFeedId: userTable.activeFeedId,
			locale: userTable.locale
		})
		.from(userTable)
		.where(eq(userTable.id, userId));

	if (currentUser?.hasCompletedSetup) {
		return {
			ok: false,
			status: 400,
			error: tServer(getServerRequestLocale(), 'server.errors.setupAlreadyCompleted')
		};
	}

	const newVisibility = {
		...(currentUser?.profileVisibility || {}),
		isPublicProfile: input.isPublicProfile,
		requireFollowRequest: input.requireFollowRequest,
		requireMessageApproval: input.requireMessageApproval,
		showFollowers: input.showFollowers,
		showFollowing: input.showFollowing,
		allowMentions: currentUser?.profileVisibility?.allowMentions ?? true
	};

	const settings = await getInstanceSettings();
	const targetLocale = resolveRecipientLocale(
		currentUser?.locale,
		settings.generalSettings.defaultLocale
	);

	await db.transaction(async (tx) => {
		const [existingGroup] = await tx
			.select({ id: userGroups.id })
			.from(userGroups)
			.where(eq(userGroups.ownerId, userId))
			.limit(1);

		if (!existingGroup) {
			const defaultGroups =
				settings.contentDefaults.defaultGroups && settings.contentDefaults.defaultGroups.length > 0
					? settings.contentDefaults.defaultGroups
					: [
							{
								name: settings.contentDefaults.defaultGroupName || 'Amis proches',
								color: settings.contentDefaults.defaultGroupColor || '#10b981'
							}
						];

			await tx.insert(userGroups).values(
				defaultGroups.map((g) => ({
					ownerId: userId,
					name: localizeDefaultGroupName(g.name, targetLocale),
					color: g.color || '#10b981'
				}))
			);
		}

		let activeFeedId = currentUser?.activeFeedId;
		const existingFeeds = await tx
			.select({ id: userFeeds.id })
			.from(userFeeds)
			.where(eq(userFeeds.userId, userId));

		if (existingFeeds.length === 0) {
			const defaultFeeds: DefaultFeedConfig[] =
				settings.contentDefaults.defaultFeeds && settings.contentDefaults.defaultFeeds.length > 0
					? settings.contentDefaults.defaultFeeds
					: [
							{
								name: 'Chronologique',
								source: 'public',
								sortMode: 'chrono',
								timeWindow: '7d'
							}
						];

			const inserted = await tx
				.insert(userFeeds)
				.values(
					defaultFeeds.map((feed) => ({
						userId,
						name: localizeDefaultFeedName(feed.name, targetLocale),
						source: (feed.source as FeedSource) || 'public',
						sortMode: (feed.sortMode as FeedSortMode) || 'chrono',
						timeWindow: (feed.timeWindow as FeedTimeWindow) || '7d',
						icon: feed.icon || null,
						hideSeen: false,
						showStories: true
					}))
				)
				.returning();
			activeFeedId = inserted[0]?.id;
		} else if (!activeFeedId || !existingFeeds.some((f) => f.id === activeFeedId)) {
			activeFeedId = existingFeeds[0].id;
		}

		await tx
			.update(userTable)
			.set({
				name: input.name,
				bio: input.bio,
				image: input.avatarUrl ? input.avatarUrl : null,
				profileVisibility: newVisibility,
				activeFeedId,
				hasCompletedSetup: true
			})
			.where(eq(userTable.id, userId));
	});

	return { ok: true };
}

/**
 * Vérifie s'il existe au moins un utilisateur enregistré (hors compte système interne).
 */
export async function hasAnyRegisteredUser(systemUserId: string): Promise<boolean> {
	const [existingUser] = await db
		.select({ id: userTable.id })
		.from(userTable)
		.where(ne(userTable.id, systemUserId))
		.limit(1);
	return Boolean(existingUser);
}

/**
 * Inscrit un nouvel utilisateur via une clé d'invitation à usage unique (atomique).
 */
export async function registerUserWithInviteKey(params: {
	email: string;
	password: string;
	username: string;
	key: string;
	headers: Headers;
}): Promise<
	{ ok: true } | { ok: false; status: 400 | 500; message: string; invalidKey?: boolean }
> {
	const { email, password, username, key, headers } = params;

	const [existingUser] = await db
		.select({ email: userTable.email, username: userTable.username })
		.from(userTable)
		.where(or(eq(userTable.email, email), eq(userTable.username, username)));

	const locale = getServerRequestLocale();

	if (existingUser) {
		if (existingUser.email === email) {
			return { ok: false, status: 400, message: tServer(locale, 'server.errors.emailAlreadyUsed') };
		}
		if (existingUser.username === username) {
			return {
				ok: false,
				status: 400,
				message: tServer(locale, 'server.errors.usernameAlreadyTaken')
			};
		}
	}

	const [validKey] = await db
		.select()
		.from(inviteKeys)
		.where(and(eq(inviteKeys.key, key), isNull(inviteKeys.usedBy)));

	if (!validKey) {
		return {
			ok: false,
			status: 400,
			message: tServer(locale, 'server.errors.inviteKeyInvalid'),
			invalidKey: true
		};
	}

	const newUser = await auth.api.signUpEmail({
		body: { email, password, name: username },
		headers
	});

	if (!newUser || !newUser.user) {
		return {
			ok: false,
			status: 500,
			message: tServer(locale, 'server.errors.accountCreationError')
		};
	}

	const updatedKey = await db
		.update(inviteKeys)
		.set({ usedBy: newUser.user.id, usedAt: new Date() })
		.where(and(eq(inviteKeys.id, validKey.id), isNull(inviteKeys.usedBy)))
		.returning({ id: inviteKeys.id });

	if (updatedKey.length === 0) {
		await db.delete(userTable).where(eq(userTable.id, newUser.user.id));
		return {
			ok: false,
			status: 400,
			message: tServer(locale, 'server.errors.inviteKeyInvalid'),
			invalidKey: true
		};
	}

	const settings = await getInstanceSettings();
	const defaultPrivacy = settings.privacySettings;

	await db
		.update(userTable)
		.set({
			invitedById: validKey.createdBy,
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
		.where(eq(userTable.id, newUser.user.id));

	return { ok: true };
}
