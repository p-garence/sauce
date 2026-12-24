/**
 * @module server/posts/helpers
 * @description Prédicats SQL réutilisables (visibilité, masquage, vues) et formatage des publications pour le client.
 */

import { db } from '#lib/server/db/index.ts';
import { posts, hiddenPosts, postViews } from '#lib/server/db/schema/index.ts';
import { and, eq, not, exists, type SQL } from 'drizzle-orm';
import type { CarouselItem, PostData, AttachedAssetPack } from '#lib/types/index.ts';
import { canSeePostSql } from '#lib/server/permissions/index.ts';
import type { DbPostRow } from './types';

/**
 * Retourne le prédicat SQL vérifiant qu'un utilisateur (ou visiteur anonyme) a le droit de voir un post.
 */
export function canSeePost(viewerId?: string | null): SQL {
	return canSeePostSql(viewerId);
}

/**
 * Retourne le prédicat SQL excluant les publications masquées par l'utilisateur.
 */
export function notHidden(userId: string): SQL {
	return not(
		exists(
			db
				.select({ id: hiddenPosts.postId })
				.from(hiddenPosts)
				.where(and(eq(hiddenPosts.postId, posts.id), eq(hiddenPosts.userId, userId)))
		)
	);
}

/**
 * Retourne le prédicat SQL excluant les publications déjà vues par l'utilisateur.
 */
export function notSeen(userId: string): SQL {
	return not(
		exists(
			db
				.select({ id: postViews.postId })
				.from(postViews)
				.where(and(eq(postViews.postId, posts.id), eq(postViews.userId, userId)))
		)
	);
}

/**
 * Transforme des lignes de publications BDD enrichies en objets `PostData` prêts pour l'interface.
 */
export function formatPosts(
	dbPosts: DbPostRow[],
	tagsMap: Record<string, string[]> = {},
	packStatesMap?: Map<string, { isSaved: boolean; isActive: boolean; isLiked: boolean }>
): PostData[] {
	return dbPosts.map((post) => {
		let attachedPack = (post.attachedPack as unknown as AttachedAssetPack) || null;
		if (attachedPack) {
			const st = packStatesMap?.get(attachedPack.id);
			attachedPack = {
				...attachedPack,
				isSaved: st ? st.isSaved : false,
				isActive: st ? st.isActive : false,
				isLiked: st ? st.isLiked : false
			};
		}

		return {
			id: post.id,
			isSystem: Boolean(post.isSystem),
			author: {
				name: post.isSystem ? 'Le serveur' : post.author.name || 'Utilisateur Inconnu',
				id: post.isSystem ? 'server-system-user' : post.author.id,
				username: post.isSystem ? 'serveur' : post.author.username || post.author.name || 'Inconnu',
				avatar: post.isSystem ? null : post.author.image,
				isFollowing: Boolean(post.isFollowingAuthor)
			},
			groupId: post.groupId,
			content: post.content,
			postType: post.postType,
			mediaUrls: (post.mediaUrls as CarouselItem[] | null) || [],
			visibility: post.visibility,
			attachedPackId: post.attachedPackId ?? null,
			attachedPack,
			likesCount: post.likesCount,
			commentsCount: post.commentsCount,
			isLiked: Boolean(post.isLiked),
			isHidden: Boolean(post.isHidden),
			createdAt: post.createdAt,
			likedAt: post.likedAt,
			tags: tagsMap[post.id] || [],
			isRemote: Boolean(post.sourceDomain),
			remoteDomain: post.sourceDomain ?? null,
			remotePostId: post.remotePostId ?? null,
			remoteUrl: post.originalUrl ?? null
		};
	});
}
