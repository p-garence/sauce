/**
 * @module server/federation/postDeliveryOutbound
 * @description Résolution des destinataires distants et livraison sortante (`PostUpsert` / `PostDelete`).
 */

import { db } from '#lib/server/db/index.ts';
import {
	comments,
	follows,
	posts,
	user as userTable,
	userGroupMembers,
	userGroups
} from '#lib/server/db/schema/index.ts';
import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { getTagsForPosts } from '#lib/server/tags.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import { getLocalActorCard } from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain } from './identity';
import { buildInstanceBaseUrl } from './network';
import { enqueueFederationEvent } from './outbox';
import type { RemoteActorCard } from './types';

const DELIVERABLE_VISIBILITIES = new Set<string>(['public', 'followers', 'group']);

/**
 * Indique si une visibilité de publication est éligible à la livraison fédérée (`public`, `followers`, `group`).
 */
export function isFederatablePostVisibility(visibility: string): boolean {
	return DELIVERABLE_VISIBILITIES.has(visibility);
}

export const VALID_POST_TYPES = new Set<string>([
	'text',
	'image',
	'video',
	'carousel',
	'icon_set',
	'emoji_set'
]);
export const VALID_COMMENT_VISIBILITIES = new Set<string>([
	'inherit',
	'public',
	'network',
	'followers',
	'private'
]);

/**
 * Retourne la liste des domaines distants distincts comptant au moins un abonné accepté
 * de l'auteur local donné.
 */
export async function getDistinctRemoteFollowerDomains(authorId: string): Promise<string[]> {
	const rows = await db
		.selectDistinct({ homeDomain: userTable.homeDomain })
		.from(follows)
		.innerJoin(userTable, eq(follows.followerId, userTable.id))
		.where(
			and(
				eq(follows.followingId, authorId),
				eq(follows.status, 'accepted'),
				eq(userTable.isRemote, true)
			)
		);

	return rows.map((r) => r.homeDomain).filter((d): d is string => Boolean(d));
}

/**
 * Retourne les membres distants d'un groupe personnel, regroupés par domaine d'instance
 * avec leur pseudo local sur leur instance d'origine (ex: `bob` pour `bob@instance-b.tld`).
 */
export async function getRemoteGroupRecipientsByDomain(
	groupId: string
): Promise<Map<string, string[]>> {
	const rows = await db
		.select({
			username: userTable.username,
			homeDomain: userTable.homeDomain
		})
		.from(userGroupMembers)
		.innerJoin(userTable, eq(userGroupMembers.userId, userTable.id))
		.where(
			and(
				eq(userGroupMembers.groupId, groupId),
				eq(userTable.isRemote, true),
				isNotNull(userTable.homeDomain),
				isNotNull(userTable.username)
			)
		);

	const byDomain = new Map<string, Set<string>>();
	for (const row of rows) {
		if (!row.homeDomain || !row.username) continue;
		const localUsername = row.username.split('@')[0]?.trim();
		if (!localUsername) continue;
		let set = byDomain.get(row.homeDomain);
		if (!set) {
			set = new Set<string>();
			byDomain.set(row.homeDomain, set);
		}
		set.add(localUsername);
	}

	const result = new Map<string, string[]>();
	for (const [domain, usernames] of byDomain.entries()) {
		result.set(domain, Array.from(usernames));
	}
	return result;
}

export async function getDistinctRemoteGroupMemberDomainsForOwner(
	ownerId: string
): Promise<string[]> {
	const rows = await db
		.selectDistinct({ homeDomain: userTable.homeDomain })
		.from(userGroups)
		.innerJoin(userGroupMembers, eq(userGroups.id, userGroupMembers.groupId))
		.innerJoin(userTable, eq(userGroupMembers.userId, userTable.id))
		.where(
			and(
				eq(userGroups.ownerId, ownerId),
				eq(userTable.isRemote, true),
				isNotNull(userTable.homeDomain)
			)
		);

	return rows.map((r) => r.homeDomain).filter((d): d is string => Boolean(d));
}

/**
 * Expose le payload complet d'un post public local (d'un auteur public non banni),
 * incluant son compteur de likes et ses commentaires publics (avec hiérarchie `parentId`),
 * pour `GET /api/federation/post?id=<uuid>` (matérialisation à la volée & « Voir sur mon instance »).
 */
export async function getLocalPublicFederatedPostPayload(
	postId: string,
	fallbackOrigin?: string
): Promise<{ author: RemoteActorCard; post: Record<string, unknown> } | null> {
	if (!isValidUuid(postId)) return null;

	const post = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), isNull(posts.sourceDomain), eq(posts.visibility, 'public')),
		with: {
			author: {
				columns: {
					id: true,
					username: true,
					isRemote: true,
					isBanned: true,
					profileVisibility: true
				}
			},
			attachedPack: true
		}
	});

	if (
		!post ||
		!post.author ||
		post.author.isRemote ||
		post.author.isBanned ||
		post.author.profileVisibility?.isPublicProfile === false
	) {
		return null;
	}

	const authorCard = await getLocalActorCard(post.author.username, fallbackOrigin);
	if (!authorCard) return null;

	const localDomain = getLocalInstanceDomain(fallbackOrigin);
	const [tagsMap, commentRows] = await Promise.all([
		getTagsForPosts([post.id]),
		db.query.comments.findMany({
			where: and(eq(comments.postId, post.id), ne(comments.content, '[deleted]')),
			orderBy: [asc(comments.createdAt)],
			limit: 150,
			with: {
				author: {
					columns: {
						id: true,
						username: true,
						name: true,
						bio: true,
						image: true,
						isRemote: true,
						isBanned: true,
						homeDomain: true,
						profileVisibility: true
					}
				}
			}
		})
	]);
	const tags = tagsMap[post.id] || [];

	// Exporter uniquement les commentaires issus de profils publics non bannis
	const canonicalIdByLocalCommentId = new Map<string, string>();
	const exportedComments: Array<Record<string, unknown>> = [];

	for (const c of commentRows) {
		if (!c.author || c.author.isBanned || !c.author.username) continue;
		if (c.author.profileVisibility?.isPublicProfile === false) continue;

		const commentSourceDomain = c.sourceDomain || localDomain;
		const remoteCommentId = c.remoteCommentId || c.id;
		canonicalIdByLocalCommentId.set(c.id, remoteCommentId);

		let commentActorCard: RemoteActorCard | null = null;
		let authorHandle: string | null = null;
		if (!c.author.isRemote) {
			commentActorCard = await getLocalActorCard(c.author.username, fallbackOrigin);
			if (!commentActorCard) continue;
		} else {
			authorHandle = c.author.username;
		}

		const parentRemoteCommentId = c.parentId
			? (canonicalIdByLocalCommentId.get(c.parentId) ?? null)
			: null;

		exportedComments.push({
			remoteCommentId,
			commentSourceDomain,
			parentRemoteCommentId,
			actor: commentActorCard,
			authorHandle,
			content: c.content,
			createdAt: c.createdAt.toISOString()
		});
	}

	const exportedAttachedPack =
		post.attachedPack && !post.attachedPack.isDeletedByOwner
			? {
					remotePackId: post.attachedPack.remotePackId ?? post.attachedPack.id,
					sourceDomain: post.attachedPack.sourceDomain ?? localDomain,
					kind: post.attachedPack.kind,
					name: post.attachedPack.name,
					description: post.attachedPack.description ?? null,
					payload: post.attachedPack.payload
				}
			: null;

	return {
		author: authorCard,
		post: {
			remotePostId: post.id,
			sourceDomain: localDomain,
			postType: post.postType,
			content: post.content,
			mediaUrls: post.mediaUrls ?? null,
			attachedPack: exportedAttachedPack,
			visibility: 'public',
			commentVisibility: post.commentVisibility,
			likesCount: post.likesCount,
			comments: exportedComments,
			tags,
			originalUrl: `${buildInstanceBaseUrl(localDomain)}/post/${post.id}`,
			createdAt: post.createdAt.toISOString()
		}
	};
}

/**
 * Enfile un `PostUpsert` vers chaque instance distante ayant au moins un abonné accepté de l'auteur.
 * Fonctionne pour les profils publics ET privés (`isPublicProfile = false`), car seuls les abonnés
 * acceptés sur l'instance réceptrice pourront voir un post `followers` ou d'un profil privé.
 */
export async function deliverPostUpsertToRemoteFollowers(postId: string): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const post = await db.query.posts.findFirst({
		where: eq(posts.id, postId),
		with: {
			author: {
				columns: { id: true, username: true, isRemote: true, isBanned: true }
			},
			attachedPack: true
		}
	});

	if (!post || post.sourceDomain || !post.author || post.author.isRemote || post.author.isBanned) {
		return 0;
	}

	if (!DELIVERABLE_VISIBILITIES.has(post.visibility)) {
		return 0;
	}

	const authorCard = await getLocalActorCard(post.author.username);
	if (!authorCard) return 0;

	const localDomain = getLocalInstanceDomain();
	const tagsMap = await getTagsForPosts([post.id]);
	const tags = tagsMap[post.id] || [];

	const exportedAttachedPack =
		post.attachedPack && !post.attachedPack.isDeletedByOwner
			? {
					remotePackId: post.attachedPack.remotePackId ?? post.attachedPack.id,
					sourceDomain: post.attachedPack.sourceDomain ?? localDomain,
					kind: post.attachedPack.kind,
					name: post.attachedPack.name,
					description: post.attachedPack.description ?? null,
					payload: post.attachedPack.payload
				}
			: null;

	const basePostPayload = {
		remotePostId: post.id,
		sourceDomain: localDomain,
		postType: post.postType,
		content: post.content,
		mediaUrls: post.mediaUrls ?? null,
		attachedPack: exportedAttachedPack,
		visibility: post.visibility,
		commentVisibility: post.commentVisibility,
		likesCount: post.likesCount,
		tags,
		originalUrl: `${buildInstanceBaseUrl(localDomain)}/post/${post.id}`,
		createdAt: post.createdAt.toISOString()
	};

	// Cas particulier `group` (ex: Amis proches) : livraison ciblée uniquement aux instances
	// comptant des membres distants dans ce groupe, avec leurs pseudos locaux autorisés.
	if (post.visibility === 'group') {
		if (!post.groupId) return 0;
		const recipientsByDomain = await getRemoteGroupRecipientsByDomain(post.groupId);
		if (recipientsByDomain.size === 0) return 0;

		await Promise.all(
			Array.from(recipientsByDomain.entries()).map(([targetDomain, recipientUsernames]) =>
				enqueueFederationEvent({
					targetDomain,
					eventType: 'PostUpsert',
					payload: {
						author: authorCard,
						post: {
							...basePostPayload,
							recipientUsernames
						}
					}
				})
			)
		);

		return recipientsByDomain.size;
	}

	const targetDomains = await getDistinctRemoteFollowerDomains(post.authorId);
	if (targetDomains.length === 0) return 0;

	const payload = {
		author: authorCard,
		post: basePostPayload
	};

	await Promise.all(
		targetDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'PostUpsert',
				payload
			})
		)
	);

	return targetDomains.length;
}

/**
 * Enfile un `PostDelete` vers chaque instance distante ayant au moins un abonné accepté
 * ou un membre distant dans un groupe de l'auteur.
 */
export async function deliverPostDeleteToRemoteFollowers(params: {
	postId: string;
	authorId: string;
	extraTargetDomains?: string[];
}): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const [followerDomains, groupDomains] = await Promise.all([
		getDistinctRemoteFollowerDomains(params.authorId),
		getDistinctRemoteGroupMemberDomainsForOwner(params.authorId)
	]);
	const targetDomains = Array.from(
		new Set([...followerDomains, ...groupDomains, ...(params.extraTargetDomains ?? [])])
	);
	if (targetDomains.length === 0) return 0;

	const localDomain = getLocalInstanceDomain();

	await Promise.all(
		targetDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'PostDelete',
				payload: {
					remotePostId: params.postId,
					sourceDomain: localDomain
				}
			})
		)
	);

	return targetDomains.length;
}
