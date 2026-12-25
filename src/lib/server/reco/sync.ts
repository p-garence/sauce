/**
 * @module server/reco/sync
 * @description Synchronisation temps réel non-bloquante vers `social_reco` :
 * - Invariant fédération : seuls les posts LOCAUX (`sourceDomain IS NULL`), `public`, sur une instance publique
 *   et d'auteurs locaux publics non bannis sont indexés (jamais les posts fédérés d'autres instances).
 * - Invariant vie privée : les interactions (`like`, `comment`, `hide`, `follow`) ne sont envoyées (sous clé HMAC)
 *   que si `consentLevel === 'total'` ; toute sortie du mode `total` purge immédiatement l'acteur distant.
 */

import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	postTags,
	posts,
	recoServers,
	tags as tagsTable,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { getLocalInstanceDomain } from '#lib/server/federation/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import {
	postRecoDeletePosts,
	postRecoIngestEvents,
	postRecoIngestPosts,
	postRecoPurgeActor,
	postRecoRefreshGraph,
	type RecoIngestPostPayload,
	type RecoServerTarget
} from './client';
import { computeAnonActorKey, getActiveRecoServerTargets } from './servers';

function resolveIngestMediaType(postType: string): 'text' | 'image' | 'video' | 'carousel' {
	if (postType === 'image' || postType === 'video' || postType === 'carousel') return postType;
	return 'text';
}

export function isPostEligibleForRecoIndex(input: {
	isPublicInstance: boolean;
	sourceDomain: string | null;
	authorIsRemote: boolean;
	isSystem: boolean;
	visibility: string;
	authorIsBanned: boolean;
	authorUsername: string | null | undefined;
	authorIsPublicProfile: boolean;
}): boolean {
	return (
		input.isPublicInstance &&
		input.sourceDomain === null &&
		!input.authorIsRemote &&
		!input.isSystem &&
		input.visibility === 'public' &&
		!input.authorIsBanned &&
		Boolean(input.authorUsername && input.authorUsername.trim()) &&
		input.authorIsPublicProfile
	);
}

/**
 * Envoie par lots de 200 tous les posts locaux publics existants (d'auteurs locaux publics non bannis)
 * vers un serveur `social_reco`, puis déclenche un rafraîchissement immédiat du graphe de co-engagement.
 */
export async function backfillPublicPostsToRecoServer(
	serverId: string,
	fallbackOrigin?: string
): Promise<{ upserted: number }> {
	const [server, settings] = await Promise.all([
		db.select().from(recoServers).where(eq(recoServers.id, serverId)).limit(1),
		getInstanceSettings()
	]);
	if (!server[0]) throw new Error('Serveur introuvable.');
	if (settings.privacySettings.isPublicInstance === false) {
		throw new Error("Impossible d'indexer les publications tant que l'instance est en mode privé.");
	}
	const targetServer = server[0];

	const localDomain = getLocalInstanceDomain(fallbackOrigin).toLowerCase();
	const rows = await db
		.select({
			id: posts.id,
			postType: posts.postType,
			likesCount: posts.likesCount,
			commentsCount: posts.commentsCount,
			createdAt: posts.createdAt,
			authorUsername: userTable.username,
			authorVisibility: userTable.profileVisibility
		})
		.from(posts)
		.innerJoin(userTable, eq(posts.authorId, userTable.id))
		.where(
			and(
				isNull(posts.sourceDomain),
				eq(posts.isSystem, false),
				eq(posts.visibility, 'public'),
				eq(userTable.isRemote, false),
				eq(userTable.isBanned, false)
			)
		)
		.orderBy(desc(posts.createdAt))
		.limit(2000);

	const eligible = rows.filter(
		(r) => Boolean(r.authorUsername) && r.authorVisibility?.isPublicProfile !== false
	);
	if (eligible.length === 0) return { upserted: 0 };

	const postIds = eligible.map((r) => r.id);
	const tagRows = await db
		.select({ postId: postTags.postId, name: tagsTable.name })
		.from(postTags)
		.innerJoin(tagsTable, eq(postTags.tagId, tagsTable.id))
		.where(inArray(postTags.postId, postIds));

	const tagsByPost = new Map<string, string[]>();
	for (const tr of tagRows) {
		const list = tagsByPost.get(tr.postId) ?? [];
		list.push(tr.name);
		tagsByPost.set(tr.postId, list);
	}

	const target: RecoServerTarget = {
		id: targetServer.id,
		baseUrl: targetServer.baseUrl,
		apiToken: targetServer.apiToken
	};

	let totalUpserted = 0;
	for (let i = 0; i < eligible.length; i += 200) {
		const batch: RecoIngestPostPayload[] = eligible.slice(i, i + 200).map((r) => ({
			originDomain: localDomain,
			postId: r.id,
			authorUsername: r.authorUsername!,
			mediaType: resolveIngestMediaType(r.postType),
			tags: tagsByPost.get(r.id) ?? [],
			likesCount: r.likesCount,
			commentsCount: r.commentsCount,
			createdAt: r.createdAt.toISOString()
		}));

		const res = await postRecoIngestPosts(target, batch, { bypassCircuit: true });
		totalUpserted += res.upserted;
	}

	await postRecoRefreshGraph(target).catch(() => {});
	return { upserted: totalUpserted };
}

/**
 * Synchronise en arrière-plan un post local vers les serveurs `social_reco` actifs.
 * Si un post passe en visibilité restreinte (ou si l'instance/profil devient privé), il est immédiatement retiré.
 */
export async function notifyRecoPostUpsert(postId: string): Promise<void> {
	const [servers, settings] = await Promise.all([
		getActiveRecoServerTargets(),
		getInstanceSettings()
	]);
	if (servers.length === 0) return;

	const localDomain = getLocalInstanceDomain().toLowerCase();
	const [row] = await db
		.select({
			id: posts.id,
			sourceDomain: posts.sourceDomain,
			isSystem: posts.isSystem,
			visibility: posts.visibility,
			postType: posts.postType,
			likesCount: posts.likesCount,
			commentsCount: posts.commentsCount,
			createdAt: posts.createdAt,
			authorUsername: userTable.username,
			authorIsRemote: userTable.isRemote,
			authorIsBanned: userTable.isBanned,
			authorVisibility: userTable.profileVisibility
		})
		.from(posts)
		.innerJoin(userTable, eq(posts.authorId, userTable.id))
		.where(eq(posts.id, postId))
		.limit(1);

	if (!row || row.sourceDomain !== null || row.authorIsRemote) return;

	const isEligible = isPostEligibleForRecoIndex({
		isPublicInstance: settings.privacySettings.isPublicInstance !== false,
		sourceDomain: row.sourceDomain,
		authorIsRemote: row.authorIsRemote,
		isSystem: row.isSystem,
		visibility: row.visibility,
		authorIsBanned: row.authorIsBanned,
		authorUsername: row.authorUsername,
		authorIsPublicProfile: row.authorVisibility?.isPublicProfile !== false
	});

	if (!isEligible) {
		await Promise.all(
			servers.map((srv) =>
				postRecoDeletePosts(srv, { originDomain: localDomain, postIds: [row.id] }).catch(() => {})
			)
		);
		return;
	}

	const tagRows = await db
		.select({ name: tagsTable.name })
		.from(postTags)
		.innerJoin(tagsTable, eq(postTags.tagId, tagsTable.id))
		.where(eq(postTags.postId, row.id));

	const payload: RecoIngestPostPayload = {
		originDomain: localDomain,
		postId: row.id,
		authorUsername: row.authorUsername!,
		mediaType: resolveIngestMediaType(row.postType),
		tags: tagRows.map((t) => t.name),
		likesCount: row.likesCount,
		commentsCount: row.commentsCount,
		createdAt: row.createdAt.toISOString()
	};

	await Promise.all(servers.map((srv) => postRecoIngestPosts(srv, [payload]).catch(() => {})));
}

export async function notifyRecoPostDelete(postIds: string[]): Promise<void> {
	if (postIds.length === 0) return;
	const servers = await getActiveRecoServerTargets();
	if (servers.length === 0) return;

	const localDomain = getLocalInstanceDomain().toLowerCase();
	await Promise.all(
		servers.map((srv) =>
			postRecoDeletePosts(srv, { originDomain: localDomain, postIds }).catch(() => {})
		)
	);
}

export async function notifyRecoAuthorUnlisted(authorUsername: string): Promise<void> {
	if (!authorUsername.trim()) return;
	const allServers = await db.select().from(recoServers);
	if (allServers.length === 0) return;

	const localDomain = getLocalInstanceDomain().toLowerCase();
	await Promise.all(
		allServers.map((srv) =>
			postRecoDeletePosts(
				{ id: srv.id, baseUrl: srv.baseUrl, apiToken: srv.apiToken },
				{
					originDomain: localDomain,
					authorUsername: authorUsername.trim()
				}
			).catch(() => {})
		)
	);
}

/**
 * Purge l'intégralité des publications indexées du domaine local sur tous les serveurs `social_reco`
 * (ex: lorsque l'instance entière passe en mode privé).
 */
export async function notifyRecoInstanceDomainPurge(fallbackOrigin?: string): Promise<void> {
	const allServers = await db.select().from(recoServers);
	if (allServers.length === 0) return;

	const localDomain = getLocalInstanceDomain(fallbackOrigin).toLowerCase();
	await Promise.all(
		allServers.map((srv) =>
			postRecoDeletePosts(
				{ id: srv.id, baseUrl: srv.baseUrl, apiToken: srv.apiToken },
				{
					originDomain: localDomain,
					purgeAllDomain: true
				}
			).catch(() => {})
		)
	);
}

/**
 * Ré-indexe toutes les publications locales publiques d'un utilisateur donné
 * (après retour d'un profil en public, débannissement, changement de pseudo ou passage en masse vers public).
 */
export async function syncUserPublicPostsToReco(userId: string): Promise<void> {
	const [servers, settings] = await Promise.all([
		getActiveRecoServerTargets(),
		getInstanceSettings()
	]);
	if (servers.length === 0 || settings.privacySettings.isPublicInstance === false) return;

	const [author] = await db
		.select({
			username: userTable.username,
			isRemote: userTable.isRemote,
			isBanned: userTable.isBanned,
			profileVisibility: userTable.profileVisibility
		})
		.from(userTable)
		.where(eq(userTable.id, userId))
		.limit(1);

	if (
		!author ||
		author.isRemote ||
		author.isBanned ||
		!author.username ||
		author.profileVisibility?.isPublicProfile === false
	) {
		return;
	}

	const userPosts = await db
		.select({
			id: posts.id,
			postType: posts.postType,
			likesCount: posts.likesCount,
			commentsCount: posts.commentsCount,
			createdAt: posts.createdAt
		})
		.from(posts)
		.where(
			and(
				eq(posts.authorId, userId),
				isNull(posts.sourceDomain),
				eq(posts.isSystem, false),
				eq(posts.visibility, 'public')
			)
		)
		.orderBy(desc(posts.createdAt))
		.limit(500);

	if (userPosts.length === 0) return;

	const postIds = userPosts.map((p) => p.id);
	const tagRows = await db
		.select({ postId: postTags.postId, name: tagsTable.name })
		.from(postTags)
		.innerJoin(tagsTable, eq(postTags.tagId, tagsTable.id))
		.where(inArray(postTags.postId, postIds));

	const tagsByPost = new Map<string, string[]>();
	for (const tr of tagRows) {
		const list = tagsByPost.get(tr.postId) ?? [];
		list.push(tr.name);
		tagsByPost.set(tr.postId, list);
	}

	const localDomain = getLocalInstanceDomain().toLowerCase();
	for (let i = 0; i < userPosts.length; i += 200) {
		const batch: RecoIngestPostPayload[] = userPosts.slice(i, i + 200).map((p) => ({
			originDomain: localDomain,
			postId: p.id,
			authorUsername: author.username!,
			mediaType: resolveIngestMediaType(p.postType),
			tags: tagsByPost.get(p.id) ?? [],
			likesCount: p.likesCount,
			commentsCount: p.commentsCount,
			createdAt: p.createdAt.toISOString()
		}));

		await Promise.all(servers.map((srv) => postRecoIngestPosts(srv, batch).catch(() => {})));
	}
}

/**
 * Envoie une interaction explicite (`like`, `comment`, `hide`, `follow`) sous pseudonyme HMAC
 * UNIQUEMENT si l'utilisateur a choisi `consentLevel === 'total'` et que la cible est publique.
 */
export async function notifyRecoUserInteraction(params: {
	userId: string;
	action: 'add' | 'remove';
	kind: 'like' | 'comment' | 'hide' | 'follow';
	postId?: string;
	targetAuthorId?: string;
}): Promise<void> {
	const servers = await getActiveRecoServerTargets();
	if (servers.length === 0) return;

	const [actor] = await db
		.select({
			consentLevel: userTable.consentLevel,
			isRemote: userTable.isRemote,
			isBanned: userTable.isBanned
		})
		.from(userTable)
		.where(eq(userTable.id, params.userId))
		.limit(1);

	if (!actor || actor.isRemote || actor.isBanned || actor.consentLevel !== 'total') {
		return;
	}

	const localDomain = getLocalInstanceDomain().toLowerCase();

	if (params.kind === 'follow') {
		if (!params.targetAuthorId) return;
		const [targetUser] = await db
			.select({
				username: userTable.username,
				isRemote: userTable.isRemote,
				homeDomain: userTable.homeDomain,
				profileVisibility: userTable.profileVisibility
			})
			.from(userTable)
			.where(eq(userTable.id, params.targetAuthorId))
			.limit(1);

		if (!targetUser?.username || targetUser.profileVisibility?.isPublicProfile === false) {
			return;
		}
		const originDomain =
			targetUser.isRemote && targetUser.homeDomain
				? targetUser.homeDomain.toLowerCase()
				: localDomain;
		const authorUsername = targetUser.username.split('@')[0];

		await Promise.all(
			servers.map((srv) =>
				postRecoIngestEvents(srv, [
					{
						anonActorKey: computeAnonActorKey(srv.hmacSalt, params.userId),
						action: params.action,
						kind: 'follow',
						originDomain,
						authorUsername
					}
				]).catch(() => {})
			)
		);
		return;
	}

	if (!params.postId) return;
	const [targetPost] = await db
		.select({
			id: posts.id,
			visibility: posts.visibility,
			sourceDomain: posts.sourceDomain,
			remotePostId: posts.remotePostId,
			authorVisibility: userTable.profileVisibility
		})
		.from(posts)
		.innerJoin(userTable, eq(posts.authorId, userTable.id))
		.where(eq(posts.id, params.postId))
		.limit(1);

	if (
		!targetPost ||
		targetPost.visibility !== 'public' ||
		targetPost.authorVisibility?.isPublicProfile === false
	) {
		return;
	}

	const originDomain = targetPost.sourceDomain
		? targetPost.sourceDomain.toLowerCase()
		: localDomain;
	const effectivePostId =
		targetPost.sourceDomain && targetPost.remotePostId ? targetPost.remotePostId : targetPost.id;

	await Promise.all(
		servers.map((srv) =>
			postRecoIngestEvents(srv, [
				{
					anonActorKey: computeAnonActorKey(srv.hmacSalt, params.userId),
					action: params.action,
					kind: params.kind,
					originDomain,
					postId: effectivePostId
				}
			]).catch(() => {})
		)
	);
}

/**
 * Purge immédiatement tous les signaux pseudonymisés d'un utilisateur sur tous les serveurs `social_reco`
 * (appelé lorsqu'il repasse de `consentLevel = 'total'` à `'partial'` ou `'none'`, ou en cas de ban/suppression).
 */
export async function purgeUserFromAllRecoServers(userId: string): Promise<void> {
	const allServers = await db.select().from(recoServers);
	if (allServers.length === 0) return;

	await Promise.all(
		allServers.map((srv) =>
			postRecoPurgeActor(
				{ id: srv.id, baseUrl: srv.baseUrl, apiToken: srv.apiToken },
				computeAnonActorKey(srv.hmacSalt, userId)
			).catch(() => {})
		)
	);
}
