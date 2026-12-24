/**
 * @module server/federation/postDelivery
 * @description Livraison ciblée des publications (`PostUpsert` / `PostDelete`) vers les instances
 * ayant des abonnés distants acceptés (1 seul push par domaine, compatible profils publics et privés).
 */

import { db } from '#lib/server/db/index.ts';
import {
	comments,
	federatedPostRecipients,
	follows,
	posts,
	user as userTable,
	userGroupMembers,
	userGroups
} from '#lib/server/db/schema/index.ts';
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { getTagsForPosts, syncPostTags } from '#lib/server/tags.ts';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';
import { upsertRemoteAssetPack } from '#lib/server/assetPacks/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type {
	CarouselItem,
	CommentVisibility,
	PostType,
	PostVisibility
} from '#lib/types/index.ts';
import {
	ensureKnownInstance,
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard,
	resolveRemoteActorByHandle
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import {
	buildFederationMediaProxyUrl,
	buildInstanceBaseUrl,
	normalizeInstanceDomain,
	sendSignedFederationGet
} from './network';
import { enqueueFederationEvent } from './outbox';
import type { RemoteActorCard } from './types';
import { isEphemeralFederatedPostId, parseEphemeralFederatedPostId } from './helpers';

export { isEphemeralFederatedPostId, parseEphemeralFederatedPostId };

const DELIVERABLE_VISIBILITIES = new Set<string>(['public', 'followers', 'group']);

/**
 * Indique si une visibilité de publication est éligible à la livraison fédérée (`public`, `followers`, `group`).
 */
export function isFederatablePostVisibility(visibility: string): boolean {
	return DELIVERABLE_VISIBILITIES.has(visibility);
}

const VALID_POST_TYPES = new Set<string>([
	'text',
	'image',
	'video',
	'carousel',
	'icon_set',
	'emoji_set'
]);
const VALID_COMMENT_VISIBILITIES = new Set<string>([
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

function proxyMediaUrls(domain: string, rawMedia: unknown): CarouselItem[] | null {
	if (!Array.isArray(rawMedia)) return null;
	const result: CarouselItem[] = [];

	for (const entry of rawMedia) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const type = item.type;
		const content = typeof item.content === 'string' ? item.content : '';
		if (type === 'text') {
			result.push({
				type: 'text',
				content,
				align:
					item.align === 'left' || item.align === 'center' || item.align === 'right'
						? item.align
						: undefined
			});
		} else if (type === 'image' || type === 'video') {
			const proxied = buildFederationMediaProxyUrl(domain, content);
			if (!proxied) continue;
			const proxiedPoster =
				typeof item.poster === 'string'
					? (buildFederationMediaProxyUrl(domain, item.poster) ?? undefined)
					: undefined;
			result.push({
				type,
				content: proxied,
				...(proxiedPoster ? { poster: proxiedPoster } : {})
			});
		}
	}

	return result.length > 0 ? result : null;
}

async function importRemotePublicComments(params: {
	localPostId: string;
	sourceDomain: string;
	rawComments: unknown;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<void> {
	if (!Array.isArray(params.rawComments) || params.rawComments.length === 0) return;

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	const existingRows = await db
		.select({
			id: comments.id,
			remoteCommentId: comments.remoteCommentId,
			sourceDomain: comments.sourceDomain
		})
		.from(comments)
		.where(eq(comments.postId, params.localPostId));

	const localIdByCanonical = new Map<string, string>();
	for (const row of existingRows) {
		localIdByCanonical.set(row.remoteCommentId || row.id, row.id);
	}

	let insertedAny = false;
	for (const entry of params.rawComments.slice(0, 150)) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const remoteCommentId =
			typeof item.remoteCommentId === 'string' ? item.remoteCommentId.trim() : '';
		const content = typeof item.content === 'string' ? item.content.trim() : '';
		if (!remoteCommentId || !content) continue;
		if (localIdByCanonical.has(remoteCommentId)) continue;

		const rawCommentDomain =
			typeof item.commentSourceDomain === 'string'
				? item.commentSourceDomain.trim()
				: params.sourceDomain;
		let commentDomain: string;
		try {
			commentDomain = normalizeInstanceDomain(rawCommentDomain);
		} catch {
			continue;
		}

		let authorId: string | null = null;
		const storedSourceDomain: string | null = commentDomain;
		const storedRemoteId: string | null = remoteCommentId;

		if (commentDomain === localDomain) {
			// Commentaire initialement écrit depuis cette instance : vérifier s'il existe déjà par son UUID
			if (isValidUuid(remoteCommentId)) {
				const localExisting = await db.query.comments.findFirst({
					where: and(eq(comments.id, remoteCommentId), eq(comments.postId, params.localPostId)),
					columns: { id: true }
				});
				if (localExisting) {
					localIdByCanonical.set(remoteCommentId, localExisting.id);
					continue;
				}
			}
			continue;
		} else if (commentDomain === params.sourceDomain) {
			const validatedCard = parseAndValidateRemoteActorCard(item.actor, params.sourceDomain);
			if (!validatedCard || !validatedCard.isPublicProfile) continue;
			const remoteUser = await ensureRemoteUser(validatedCard);
			authorId = remoteUser.id;
		} else if (typeof item.authorHandle === 'string' && item.authorHandle.includes('@')) {
			const resolved = await resolveRemoteActorByHandle(item.authorHandle, {
				fallbackOrigin: params.fallbackOrigin,
				fetchImpl: params.fetchImpl
			}).catch(() => null);
			if (!resolved) continue;
			authorId = resolved.id;
		}

		if (!authorId) continue;

		const parentRemoteId =
			typeof item.parentRemoteCommentId === 'string' ? item.parentRemoteCommentId.trim() : '';
		const parentId = parentRemoteId ? (localIdByCanonical.get(parentRemoteId) ?? null) : null;

		const parsedDate = typeof item.createdAt === 'string' ? new Date(item.createdAt) : new Date();
		const createdAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

		const [inserted] = await db
			.insert(comments)
			.values({
				postId: params.localPostId,
				authorId,
				parentId,
				content: content.slice(0, 2000),
				sourceDomain: storedSourceDomain,
				remoteCommentId: storedRemoteId,
				createdAt
			})
			.onConflictDoNothing()
			.returning({ id: comments.id });

		if (inserted) {
			insertedAny = true;
			localIdByCanonical.set(remoteCommentId, inserted.id);
		}
	}

	if (insertedAny) {
		await db
			.update(posts)
			.set({
				commentsCount: sql`(SELECT count(*)::int FROM ${comments} c WHERE c.post_id = ${params.localPostId} AND c.content <> '[deleted]')`
			})
			.where(eq(posts.id, params.localPostId));
	}
}

async function upsertMaterializedRemotePost(params: {
	sourceDomain: string;
	authorCard: RemoteActorCard;
	rawPost: Record<string, unknown>;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<string> {
	const { sourceDomain, authorCard, rawPost } = params;

	const postDomain =
		typeof rawPost.sourceDomain === 'string' ? normalizeInstanceDomain(rawPost.sourceDomain) : '';
	if (postDomain !== sourceDomain) {
		throw new Error('Domaine incohérent dans le post distant (anti-spoofing).');
	}

	const remotePostId = typeof rawPost.remotePostId === 'string' ? rawPost.remotePostId.trim() : '';
	if (!remotePostId) {
		throw new Error('remotePostId manquant.');
	}

	const remoteAuthor = await ensureRemoteUser(authorCard);

	const postType = VALID_POST_TYPES.has(String(rawPost.postType))
		? (String(rawPost.postType) as PostType)
		: 'text';
	const visibility: PostVisibility =
		rawPost.visibility === 'group'
			? 'group'
			: rawPost.visibility === 'followers'
				? 'followers'
				: 'public';
	const commentVisibility: CommentVisibility = VALID_COMMENT_VISIBILITIES.has(
		String(rawPost.commentVisibility)
	)
		? (String(rawPost.commentVisibility) as CommentVisibility)
		: 'inherit';

	let resolvedGroupRecipientIds: string[] = [];
	if (visibility === 'group') {
		const rawRecipients = Array.isArray(rawPost.recipientUsernames)
			? rawPost.recipientUsernames
					.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
					.map((u) => u.trim().toLowerCase())
			: [];
		const uniqueRecipients = Array.from(new Set(rawRecipients));

		if (uniqueRecipients.length > 0) {
			const localUsers = await db
				.select({ id: userTable.id })
				.from(userTable)
				.where(
					and(
						eq(userTable.isRemote, false),
						inArray(sql`lower(${userTable.username})`, uniqueRecipients)
					)
				);
			resolvedGroupRecipientIds = localUsers.map((u) => u.id);
		}

		if (resolvedGroupRecipientIds.length === 0) {
			// Aucun destinataire local valide sur cette instance : supprimer une éventuelle copie antérieure et ignorer
			await db
				.delete(posts)
				.where(and(eq(posts.sourceDomain, sourceDomain), eq(posts.remotePostId, remotePostId)));
			return '';
		}
	}

	const proxiedMedia = proxyMediaUrls(sourceDomain, rawPost.mediaUrls);
	let materializedAttachedPackId: string | null = null;
	if (rawPost.attachedPack && typeof rawPost.attachedPack === 'object') {
		const rawPack = rawPost.attachedPack as Record<string, unknown>;
		const rawRemotePackId =
			typeof rawPack.remotePackId === 'string' ? rawPack.remotePackId.trim() : '';
		const rawPackName = typeof rawPack.name === 'string' ? rawPack.name.trim() : '';
		if (rawRemotePackId && isAssetPackKind(rawPack.kind)) {
			const cfg = getAssetPackConfig(rawPack.kind);
			const validated = cfg.validatePayload(rawPack.payload);
			const proxiedPayload = cfg.rewriteMediaUrls(
				validated as never,
				(u) => buildFederationMediaProxyUrl(sourceDomain, u) ?? u
			);
			const savedPack = await upsertRemoteAssetPack({
				sourceDomain,
				remotePackId: rawRemotePackId,
				ownerId: remoteAuthor.id,
				kind: rawPack.kind,
				name: rawPackName || 'Pack distant',
				description: typeof rawPack.description === 'string' ? rawPack.description : null,
				payload: proxiedPayload as never
			}).catch(() => null);
			if (savedPack) {
				materializedAttachedPackId = savedPack.id;
			}
		}
	}

	const content = typeof rawPost.content === 'string' ? rawPost.content : null;
	const originalUrl =
		typeof rawPost.originalUrl === 'string'
			? rawPost.originalUrl.slice(0, 512)
			: `${buildInstanceBaseUrl(sourceDomain)}/post/${remotePostId}`;
	const parsedDate =
		typeof rawPost.createdAt === 'string' ? new Date(rawPost.createdAt) : new Date();
	const createdAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
	const remoteLikesCount =
		typeof rawPost.likesCount === 'number' && Number.isFinite(rawPost.likesCount)
			? Math.max(0, Math.floor(rawPost.likesCount))
			: 0;

	const [upserted] = await db
		.insert(posts)
		.values({
			authorId: remoteAuthor.id,
			postType,
			content,
			mediaUrls: proxiedMedia,
			attachedPackId: materializedAttachedPackId,
			visibility,
			commentVisibility,
			isFederated: true,
			sourceDomain,
			remotePostId,
			originalUrl,
			likesCount: remoteLikesCount,
			createdAt
		})
		.onConflictDoUpdate({
			target: [posts.sourceDomain, posts.remotePostId],
			set: {
				postType,
				content,
				mediaUrls: proxiedMedia,
				attachedPackId: materializedAttachedPackId,
				visibility,
				commentVisibility,
				originalUrl,
				likesCount: sql`GREATEST(${posts.likesCount}, ${remoteLikesCount})`
			}
		})
		.returning({ id: posts.id });

	const localPostId = upserted.id;

	if (visibility === 'group') {
		await db.transaction(async (tx) => {
			await tx
				.delete(federatedPostRecipients)
				.where(eq(federatedPostRecipients.postId, localPostId));
			if (resolvedGroupRecipientIds.length > 0) {
				await tx
					.insert(federatedPostRecipients)
					.values(resolvedGroupRecipientIds.map((userId) => ({ postId: localPostId, userId })))
					.onConflictDoNothing();
			}
		});
	} else {
		await db.delete(federatedPostRecipients).where(eq(federatedPostRecipients.postId, localPostId));
	}

	const tags = Array.isArray(rawPost.tags)
		? rawPost.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
		: [];
	if (tags.length > 0) {
		await syncPostTags(localPostId, tags);
	}

	if (Array.isArray(rawPost.comments) && rawPost.comments.length > 0) {
		await importRemotePublicComments({
			localPostId,
			sourceDomain,
			rawComments: rawPost.comments,
			fallbackOrigin: params.fallbackOrigin,
			fetchImpl: params.fetchImpl
		});
	}

	return localPostId;
}

/**
 * Matérialise à la volée un post public distant (`domain` + `remotePostId`) dans la table locale `posts`
 * afin de permettre de l'afficher, le liker et le commenter directement dans l'application locale.
 */
export async function materializeRemotePublicPost(params: {
	domain: string;
	remotePostId: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
	forceRefresh?: boolean;
}): Promise<string | null> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return null;

	let domain: string;
	try {
		domain = normalizeInstanceDomain(params.domain);
	} catch {
		return null;
	}

	const remotePostId = params.remotePostId.trim();
	if (!remotePostId || !isValidUuid(remotePostId)) return null;

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	if (domain === localDomain) {
		const localPost = await db.query.posts.findFirst({
			where: and(eq(posts.id, remotePostId), isNull(posts.sourceDomain)),
			columns: { id: true }
		});
		return localPost?.id ?? null;
	}

	// Fast-path : déjà matérialisé en BDD locale (sauf si rafraîchissement explicite demandé)
	const existing = await db.query.posts.findFirst({
		where: and(eq(posts.sourceDomain, domain), eq(posts.remotePostId, remotePostId)),
		columns: { id: true }
	});
	if (existing && !params.forceRefresh) {
		return existing.id;
	}

	try {
		await ensureKnownInstance(domain, { fetchImpl: params.fetchImpl });
		const identity = await getOrCreateInstanceIdentity();
		const res = await sendSignedFederationGet<{
			author?: unknown;
			post?: Record<string, unknown>;
		}>({
			targetDomain: domain,
			pathWithQuery: `/api/federation/post?id=${encodeURIComponent(remotePostId)}`,
			senderDomain: localDomain,
			privateKeyPem: identity.privateKeyPem,
			timeoutMs: config.remoteFetchTimeoutMs,
			fetchImpl: params.fetchImpl
		});

		if (!res.ok || !res.body?.author || !res.body?.post) {
			return existing?.id ?? null;
		}

		const authorCard = parseAndValidateRemoteActorCard(res.body.author, domain);
		if (!authorCard || !authorCard.isPublicProfile) {
			return existing?.id ?? null;
		}

		return await upsertMaterializedRemotePost({
			sourceDomain: domain,
			authorCard,
			rawPost: res.body.post,
			fallbackOrigin: params.fallbackOrigin,
			fetchImpl: params.fetchImpl
		});
	} catch {
		return existing?.id ?? null;
	}
}

/**
 * Résout un identifiant de post potentiellement éphémère (`fed:<domaine>:<uuid>`) en identifiant
 * local UUID. Si le post est déjà local, le renvoie tel quel sans `materializedPostId`.
 * Si le post était éphémère, le matérialise à la volée et renseigne `materializedPostId`.
 */
export async function resolveLocalOrFederatedPostId(
	rawPostId: string,
	options?: { fallbackOrigin?: string; fetchImpl?: typeof fetch; forceRefresh?: boolean }
): Promise<{ postId: string; materializedPostId?: string } | null> {
	const cleaned = rawPostId.trim();
	if (!cleaned) return null;

	if (!isEphemeralFederatedPostId(cleaned)) {
		return { postId: cleaned };
	}

	const parsed = parseEphemeralFederatedPostId(cleaned);
	if (!parsed) return null;

	const localPostId = await materializeRemotePublicPost({
		domain: parsed.domain,
		remotePostId: parsed.remotePostId,
		fallbackOrigin: options?.fallbackOrigin,
		fetchImpl: options?.fetchImpl,
		forceRefresh: options?.forceRefresh
	});

	if (!localPostId) return null;

	return {
		postId: localPostId,
		materializedPostId: localPostId
	};
}

async function handleIncomingPostUpsert(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const authorCard = parseAndValidateRemoteActorCard(payload.author, ctx.sourceDomain);
	const rawPost =
		payload.post && typeof payload.post === 'object'
			? (payload.post as Record<string, unknown>)
			: null;
	if (!authorCard || !rawPost) {
		throw new Error('Payload PostUpsert incomplet ou auteur invalide.');
	}

	await upsertMaterializedRemotePost({
		sourceDomain: ctx.sourceDomain,
		authorCard,
		rawPost
	});
}

async function handleIncomingPostDelete(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remotePostId = typeof payload.remotePostId === 'string' ? payload.remotePostId.trim() : '';
	if (!remotePostId) {
		throw new Error('remotePostId manquant dans PostDelete.');
	}

	await db
		.delete(posts)
		.where(and(eq(posts.sourceDomain, ctx.sourceDomain), eq(posts.remotePostId, remotePostId)));
}

/**
 * Enregistre les handlers inbox pour les événements fédérés `PostUpsert` et `PostDelete`.
 */
export function registerFederationPostDeliveryHandlers(): void {
	registerInboxHandler('PostUpsert', handleIncomingPostUpsert);
	registerInboxHandler('PostDelete', handleIncomingPostDelete);
}
