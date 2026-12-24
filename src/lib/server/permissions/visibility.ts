/**
 * @module server/permissions/visibility
 * @description Prédicats SQL de visibilité (profils, publications, stories) et assainissement RGPD des profils.
 */

import { db } from '#lib/server/db/index.ts';
import {
	posts,
	stories,
	follows,
	userGroups,
	userGroupMembers,
	federatedPostRecipients,
	federatedStoryRecipients,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { and, eq, gt, isNull, isNotNull, exists, or, sql, type SQL } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { notBlockedSql } from './blocks';

const publicCheckUser = alias(userTable, 'pub_check_user');
const followerCheckTable = alias(follows, 'follower_check');
const federatedRecipientCheckTable = alias(federatedPostRecipients, 'fed_recipient_check');
const federatedStoryRecipientCheckTable = alias(
	federatedStoryRecipients,
	'fed_story_recipient_check'
);

/**
 * Détermine si un profil utilisateur est public (par défaut `true` si non renseigné).
 */
export function isUserProfilePublic(profileVisibility?: Record<string, unknown> | null): boolean {
	if (!profileVisibility || typeof profileVisibility !== 'object') return true;
	return profileVisibility.isPublicProfile !== false;
}

/**
 * Condition SQL vérifiant que l'utilisateur identifié par `userIdColumn` a un profil public.
 */
export function isPublicProfileSql(userIdColumn: AnyPgColumn): SQL {
	return exists(
		db
			.select({ id: publicCheckUser.id })
			.from(publicCheckUser)
			.where(
				and(
					eq(publicCheckUser.id, userIdColumn),
					sql`COALESCE((${publicCheckUser.profileVisibility}->>'isPublicProfile')::boolean, true) = true`
				)
			)
	);
}

/**
 * Condition SQL vérifiant que `viewerId` est abonné accepté à l'utilisateur `authorIdColumn`.
 */
export function isAcceptedFollowerSql(viewerId: string, authorIdColumn: AnyPgColumn): SQL {
	return exists(
		db
			.select({ id: followerCheckTable.followingId })
			.from(followerCheckTable)
			.where(
				and(
					eq(followerCheckTable.followerId, viewerId),
					eq(followerCheckTable.followingId, authorIdColumn),
					eq(followerCheckTable.status, 'accepted')
				)
			)
	);
}

/**
 * Condition SQL vérifiant que `viewerId` est destinataire explicite d'un post de groupe fédéré.
 */
export function isFederatedPostRecipientSql(viewerId: string, postIdColumn: AnyPgColumn): SQL {
	return exists(
		db
			.select({ postId: federatedRecipientCheckTable.postId })
			.from(federatedRecipientCheckTable)
			.where(
				and(
					eq(federatedRecipientCheckTable.userId, viewerId),
					eq(federatedRecipientCheckTable.postId, postIdColumn)
				)
			)
	);
}

/**
 * Filtre SQL Drizzle déterminant si `viewerId` (ou un visiteur anonyme si `null`)
 * est autorisé à voir une publication.
 * Un post d'un profil privé (`isPublicProfile = false`) n'est visible que par son auteur
 * et ses abonnés acceptés (ou membres du groupe ciblé).
 */
export function canSeePostSql(viewerId?: string | null): SQL {
	const notExpired = or(isNull(posts.expiresAt), gt(posts.expiresAt, sql`now()`))!;
	const isSystem = eq(posts.isSystem, true);
	const authorIsPublic = isPublicProfileSql(posts.authorId);

	if (!viewerId) {
		const publicAndVisibleAuthor = and(eq(posts.visibility, 'public'), authorIsPublic)!;
		return and(notExpired, or(isSystem, publicAndVisibleAuthor)!)!;
	}

	const isAuthor = eq(posts.authorId, viewerId);
	const isFollower = isAcceptedFollowerSql(viewerId, posts.authorId);
	const canViewAuthorGeneralPosts = or(authorIsPublic, isFollower)!;

	const isPublic = and(eq(posts.visibility, 'public'), canViewAuthorGeneralPosts)!;
	const isNetwork = and(eq(posts.visibility, 'network'), canViewAuthorGeneralPosts)!;
	const isConnection = and(eq(posts.visibility, 'followers'), isFollower)!;

	const isGroupAllowed = and(
		eq(posts.visibility, 'group'),
		or(
			and(
				isNotNull(posts.groupId),
				or(
					exists(
						db
							.select({ groupId: userGroupMembers.groupId })
							.from(userGroupMembers)
							.where(
								and(
									eq(userGroupMembers.userId, viewerId),
									eq(userGroupMembers.groupId, posts.groupId)
								)
							)
					),
					exists(
						db
							.select({ id: userGroups.id })
							.from(userGroups)
							.where(and(eq(userGroups.id, posts.groupId), eq(userGroups.ownerId, viewerId)))
					)
				)
			),
			isFederatedPostRecipientSql(viewerId, posts.id)
		)
	);

	const visibilityMatch = or(
		isAuthor,
		isSystem,
		isPublic,
		isNetwork,
		isConnection,
		isGroupAllowed
	)!;
	return and(notExpired, notBlockedSql(viewerId, posts.authorId), visibilityMatch)!;
}

/**
 * Filtre SQL Drizzle déterminant si `viewerId` est autorisé à voir une story.
 * Par défaut, exige également que la story ne soit pas expirée (`expiresAt > now()`),
 * sauf si `options.ignoreExpiration` est activé ou si `options.allowAuthorExpired` est activé pour l'auteur lui-même.
 */
export function canSeeStorySql(
	viewerId?: string | null,
	options?: { allowAuthorExpired?: boolean; ignoreExpiration?: boolean }
): SQL {
	const now = new Date();
	const notExpired = options?.ignoreExpiration
		? undefined
		: options?.allowAuthorExpired && viewerId
			? or(eq(stories.authorId, viewerId), gt(stories.expiresAt, now))!
			: gt(stories.expiresAt, now);

	const authorIsPublic = isPublicProfileSql(stories.authorId);

	if (!viewerId) {
		const isPublic = and(
			eq(stories.visibility, 'public'),
			authorIsPublic,
			isNull(stories.sourceDomain)
		)!;
		return notExpired ? and(notExpired, isPublic)! : isPublic;
	}

	const isAuthor = eq(stories.authorId, viewerId);
	const isFollower = isAcceptedFollowerSql(viewerId, stories.authorId);
	const canViewAuthorGeneralStories = or(authorIsPublic, isFollower)!;

	const isPublic = and(eq(stories.visibility, 'public'), canViewAuthorGeneralStories)!;
	const isNetwork = and(eq(stories.visibility, 'network'), canViewAuthorGeneralStories)!;
	const isConnection = and(eq(stories.visibility, 'followers'), isFollower)!;

	const isFederatedStoryGroupRecipient = exists(
		db
			.select({ storyId: federatedStoryRecipientCheckTable.storyId })
			.from(federatedStoryRecipientCheckTable)
			.where(
				and(
					eq(federatedStoryRecipientCheckTable.userId, viewerId),
					eq(federatedStoryRecipientCheckTable.storyId, stories.id)
				)
			)
	);

	const isGroupAllowed = and(
		eq(stories.visibility, 'group'),
		or(
			and(
				isNotNull(stories.groupId),
				or(
					exists(
						db
							.select({ groupId: userGroupMembers.groupId })
							.from(userGroupMembers)
							.where(
								and(
									eq(userGroupMembers.userId, viewerId),
									eq(userGroupMembers.groupId, stories.groupId)
								)
							)
					),
					exists(
						db
							.select({ id: userGroups.id })
							.from(userGroups)
							.where(and(eq(userGroups.id, stories.groupId), eq(userGroups.ownerId, viewerId)))
					)
				)
			),
			isFederatedStoryGroupRecipient
		)
	);

	const visibilityMatch = or(isAuthor, isPublic, isNetwork, isConnection, isGroupAllowed)!;
	const remoteRequiresFollowOrGroup = or(
		isNull(stories.sourceDomain),
		isFollower,
		isFederatedStoryGroupRecipient
	)!;
	const conditions: SQL[] = [
		notBlockedSql(viewerId, stories.authorId),
		visibilityMatch,
		remoteRequiresFollowOrGroup
	];
	if (notExpired) {
		conditions.push(notExpired);
	}
	return and(...conditions)!;
}

/**
 * Nettoie un objet utilisateur issu de la BDD avant envoi au client afin de ne jamais
 * exposer l'email de connexion, les quotas ou les champs masqués par `profileVisibility`.
 */
export function sanitizeUserForViewer<T extends Record<string, unknown>>(
	target: T,
	viewerId?: string | null,
	options?: { isFollowing?: boolean }
): Partial<T> {
	const isSelf = Boolean(viewerId && target.id === viewerId);
	if (isSelf) {
		return target;
	}

	const vis = (target.profileVisibility as Record<string, boolean> | undefined) || {};
	const isPublicProfile = vis.isPublicProfile !== false;
	const isLocked = !isPublicProfile && !options?.isFollowing;

	return {
		id: target.id,
		username: target.username,
		name: target.name,
		image: target.image,
		createdAt: target.createdAt,
		role: target.role,
		followersCount: isLocked ? 0 : (target.followersCount ?? 0),
		followingCount: isLocked ? 0 : (target.followingCount ?? 0),
		bio: !isLocked && vis.bio !== false ? target.bio : null,
		site: !isLocked && vis.site ? target.site : null,
		age: !isLocked && vis.age ? target.age : null,
		genre: !isLocked && vis.genre ? target.genre : null,
		contactEmail: !isLocked && vis.contactEmail ? target.contactEmail : null,
		profileVisibility: {
			isPublicProfile,
			bio: Boolean(vis.bio !== false),
			site: Boolean(vis.site),
			age: Boolean(vis.age),
			genre: Boolean(vis.genre),
			contactEmail: Boolean(vis.contactEmail),
			requireFollowRequest: Boolean(vis.requireFollowRequest || !isPublicProfile),
			requireMessageApproval: Boolean(vis.requireMessageApproval),
			showFollowers: !isLocked && vis.showFollowers !== false,
			showFollowing: !isLocked && vis.showFollowing !== false,
			allowMentions: vis.allowMentions !== false
		}
	} as unknown as Partial<T>;
}
