/**
 * @module server/reco/localAffinity
 * @description Calcul local (100 % interne à l'instance) des affinités d'un utilisateur pour :
 * 1. Trier les bulles de stories non-vues en mode `partial` ou `total` (y compris comptes privés / amis proches).
 * 2. Construire les graines publiques éphémères (`ephemeralSeeds`) du mode `partial` sans rien stocker sur `social_reco`.
 * 3. Servir de tri de secours (circuit-breaker) si un serveur `social_reco` ne répond pas.
 */

import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	comments,
	follows,
	hiddenPosts,
	postLikes,
	posts,
	stories,
	storyLikes,
	user as userTable
} from '#lib/server/db/schema/index.ts';
import { getLocalInstanceDomain } from '#lib/server/federation/index.ts';
import type { RecoEphemeralSeeds } from './client';

const AFFINITY_WINDOW_DAYS = 90;

/**
 * Calcule un score d'affinité par auteur (`authorId -> score`) à partir des interactions explicites
 * des 90 derniers jours (likes posts = +1.0, likes stories = +1.2, commentaires = +2.0).
 */
export async function getAuthorAffinityScores(viewerId: string): Promise<Map<string, number>> {
	const cutoff = new Date(Date.now() - AFFINITY_WINDOW_DAYS * 24 * 3600 * 1000);

	const [likedPostAuthors, likedStoryAuthors, commentedPostAuthors] = await Promise.all([
		db
			.select({
				authorId: posts.authorId,
				cnt: sql<number>`count(*)::int`
			})
			.from(postLikes)
			.innerJoin(posts, eq(postLikes.postId, posts.id))
			.where(and(eq(postLikes.userId, viewerId), gte(postLikes.createdAt, cutoff)))
			.groupBy(posts.authorId)
			.limit(150),
		db
			.select({
				authorId: stories.authorId,
				cnt: sql<number>`count(*)::int`
			})
			.from(storyLikes)
			.innerJoin(stories, eq(storyLikes.storyId, stories.id))
			.where(and(eq(storyLikes.userId, viewerId), gte(storyLikes.createdAt, cutoff)))
			.groupBy(stories.authorId)
			.limit(150),
		db
			.select({
				authorId: posts.authorId,
				cnt: sql<number>`count(*)::int`
			})
			.from(comments)
			.innerJoin(posts, eq(comments.postId, posts.id))
			.where(and(eq(comments.authorId, viewerId), gte(comments.createdAt, cutoff)))
			.groupBy(posts.authorId)
			.limit(150)
	]);

	const scores = new Map<string, number>();
	const add = (authorId: string, delta: number) => {
		if (!authorId || authorId === viewerId) return;
		scores.set(authorId, (scores.get(authorId) ?? 0) + delta);
	};

	for (const row of likedPostAuthors) add(row.authorId, row.cnt * 1.0);
	for (const row of likedStoryAuthors) add(row.authorId, row.cnt * 1.2);
	for (const row of commentedPostAuthors) add(row.authorId, row.cnt * 2.0);

	return scores;
}

function formatPublicPostKey(
	post: { id: string; sourceDomain: string | null; remotePostId: string | null },
	localDomain: string
): string {
	if (post.sourceDomain && post.remotePostId) {
		return `${post.sourceDomain.toLowerCase()}/${post.remotePostId}`;
	}
	return `${localDomain}/${post.id}`;
}

function formatPublicAuthorKey(
	author: { username: string | null; isRemote: boolean; homeDomain: string | null },
	localDomain: string
): string | null {
	if (!author.username) return null;
	if (author.isRemote) {
		if (author.username.includes('@')) return author.username.toLowerCase();
		if (author.homeDomain)
			return `${author.username.toLowerCase()}@${author.homeDomain.toLowerCase()}`;
		return null;
	}
	return `${author.username.toLowerCase()}@${localDomain}`;
}

/**
 * Construit les graines publiques éphémères (`ephemeralSeeds`) pour un utilisateur en mode `partial` :
 * uniquement des références vers des posts/auteurs publics, projetées à la volée en mémoire par `social_reco`
 * sans aucun stockage persistant.
 */
export async function getEphemeralPublicSeeds(
	viewerId: string,
	fallbackOrigin?: string
): Promise<RecoEphemeralSeeds> {
	const localDomain = getLocalInstanceDomain(fallbackOrigin).toLowerCase();

	const [recentLikes, recentHides, publicFollows] = await Promise.all([
		db
			.select({
				id: posts.id,
				sourceDomain: posts.sourceDomain,
				remotePostId: posts.remotePostId,
				visibility: posts.visibility,
				authorUsername: userTable.username,
				authorIsRemote: userTable.isRemote,
				authorHomeDomain: userTable.homeDomain,
				authorVisibility: userTable.profileVisibility
			})
			.from(postLikes)
			.innerJoin(posts, eq(postLikes.postId, posts.id))
			.innerJoin(userTable, eq(posts.authorId, userTable.id))
			.where(and(eq(postLikes.userId, viewerId), eq(posts.visibility, 'public')))
			.orderBy(desc(postLikes.createdAt))
			.limit(35),
		db
			.select({
				id: posts.id,
				sourceDomain: posts.sourceDomain,
				remotePostId: posts.remotePostId
			})
			.from(hiddenPosts)
			.innerJoin(posts, eq(hiddenPosts.postId, posts.id))
			.where(and(eq(hiddenPosts.userId, viewerId), eq(posts.visibility, 'public')))
			.orderBy(desc(hiddenPosts.createdAt))
			.limit(30),
		db
			.select({
				username: userTable.username,
				isRemote: userTable.isRemote,
				homeDomain: userTable.homeDomain,
				profileVisibility: userTable.profileVisibility
			})
			.from(follows)
			.innerJoin(userTable, eq(follows.followingId, userTable.id))
			.where(and(eq(follows.followerId, viewerId), eq(follows.status, 'accepted')))
			.limit(80)
	]);

	const likedPostKeys: string[] = [];
	const engagedAuthorSet = new Set<string>();

	for (const row of recentLikes) {
		if (row.authorVisibility?.isPublicProfile === false) continue;
		likedPostKeys.push(formatPublicPostKey(row, localDomain));
		const aKey = formatPublicAuthorKey(
			{
				username: row.authorUsername,
				isRemote: row.authorIsRemote,
				homeDomain: row.authorHomeDomain
			},
			localDomain
		);
		if (aKey) engagedAuthorSet.add(aKey);
		if (likedPostKeys.length >= 25) break;
	}

	const followedAuthorKeys: string[] = [];
	for (const f of publicFollows) {
		if (f.profileVisibility?.isPublicProfile === false) continue;
		const aKey = formatPublicAuthorKey(f, localDomain);
		if (aKey) followedAuthorKeys.push(aKey);
	}

	const hiddenPostKeys = recentHides.map((h) => formatPublicPostKey(h, localDomain));

	return {
		likedPostKeys,
		engagedAuthorKeys: Array.from(engagedAuthorSet).slice(0, 25),
		followedAuthorKeys: Array.from(new Set(followedAuthorKeys)).slice(0, 50),
		hiddenPostKeys
	};
}
