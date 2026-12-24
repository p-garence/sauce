/**
 * @module server/posts/crud
 * @description Création, lecture unitaire et mise à jour de base des publications.
 */

import { and, sql, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	posts,
	postLikes,
	hiddenPosts,
	follows,
	userAssetPacks
} from '#lib/server/db/schema/index.ts';
import type {
	CarouselItem,
	PostData,
	PostType,
	PostVisibility,
	AttachedAssetPack
} from '#lib/types/index.ts';
import { getTagsForPosts, attachTagsToPost, extractTags } from '#lib/server/tags.ts';
import { notifyMentions } from '#lib/server/mentions.ts';
import { canSeePost } from './helpers';

/**
 * Crée un nouveau post en base de données, détermine automatiquement son type
 * (text, image, video, carousel), associe les tags détectés et notifie les mentions @username.
 *
 * @param params - Données de création (auteur, contenu, slides médias, visibilité, groupe optionnel, etc.)
 * @returns Le post créé avec son identifiant { id: string }
 */
export async function createPost(params: {
	authorId: string;
	content: string | null;
	mediaUrls: CarouselItem[];
	visibility: PostVisibility;
	groupId?: string | null;
	createdAt?: Date; // Optionnel : utile pour l'admin qui génère des posts dans le passé
	tags?: string[];
	isSystem?: boolean;
	postType?: PostType;
	attachedPackId?: string | null;
}) {
	const {
		authorId,
		content,
		mediaUrls,
		visibility,
		groupId,
		createdAt,
		tags: explicitTags,
		isSystem,
		attachedPackId
	} = params;

	// Détermination automatique du type si non spécifié
	let postType: PostType = params.postType || 'text';
	if (!params.postType) {
		const hasVideo = mediaUrls.some((m) => m.type === 'video');
		const hasImage = mediaUrls.some((m) => m.type === 'image');

		if (mediaUrls.length > 1) {
			postType = 'carousel';
		} else if (hasVideo) {
			postType = 'video';
		} else if (hasImage) {
			postType = 'image';
		}
	}

	// Insertion
	const [newPost] = await db
		.insert(posts)
		.values({
			authorId,
			content,
			mediaUrls,
			postType,
			attachedPackId: attachedPackId ?? null,
			visibility: visibility,
			groupId: visibility === 'group' ? (groupId ?? null) : null,
			isFederated: visibility === 'public',
			isSystem: isSystem ?? false,
			createdAt: createdAt ?? new Date()
		})
		.returning({ id: posts.id });

	// Extraction et association automatique des tags
	const textSlides = mediaUrls
		.filter((m) => m.type === 'text')
		.map((m) => m.content)
		.join(' ');
	const combinedText = `${content || ''} ${textSlides}`;
	const extracted = extractTags(combinedText);
	const allTags = Array.from(new Set([...extracted, ...(explicitTags || [])]));

	if (allTags.length > 0) {
		await attachTagsToPost(newPost.id, allTags);
	}

	// Notification des mentions @username dans le post
	await notifyMentions({
		actorId: authorId,
		text: combinedText,
		entityId: newPost.id,
		context: 'post'
	});

	return newPost;
}

/**
 * Récupère un post par son identifiant unique UUID en vérifiant les droits d'accès
 * du spectateur (canSeePost), et en agrégeant l'auteur, les tags et les statuts isLiked/isHidden.
 *
 * @param postId - Identifiant UUID du post
 * @param currentUserId - Identifiant optionnel de l'utilisateur qui consulte le post
 * @returns Le post complet PostData ou null si introuvable ou non autorisé
 */
export async function getPostById(
	postId: string,
	currentUserId?: string | null
): Promise<PostData | null> {
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(postId)) {
		return null;
	}

	const post = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), canSeePost(currentUserId)),
		extras: {
			isLiked: currentUserId
				? sql<boolean>`EXISTS (SELECT 1 FROM ${postLikes} pl WHERE pl.post_id = ${posts.id} AND pl.user_id = ${currentUserId})`.as(
						'is_liked'
					)
				: sql<boolean>`false`.as('is_liked'),
			isHidden: currentUserId
				? sql<boolean>`EXISTS (SELECT 1 FROM ${hiddenPosts} hp WHERE hp.post_id = ${posts.id} AND hp.user_id = ${currentUserId})`.as(
						'is_hidden'
					)
				: sql<boolean>`false`.as('is_hidden')
		},
		with: {
			author: { columns: { id: true, username: true, name: true, image: true } },
			attachedPack: {
				with: {
					owner: { columns: { id: true, username: true, name: true, image: true } }
				}
			}
		}
	});

	if (!post) return null;

	let isFollowing = false;
	const effectiveAuthorId = post.isSystem ? 'server-system-user' : post.authorId;
	if (currentUserId && effectiveAuthorId !== currentUserId) {
		const [followCheck] = await db
			.select({ id: follows.followingId })
			.from(follows)
			.where(
				and(
					eq(follows.followerId, currentUserId),
					eq(follows.followingId, effectiveAuthorId),
					eq(follows.status, 'accepted')
				)
			);
		isFollowing = !!followCheck;
	}

	const tagsMap = await getTagsForPosts([post.id]);

	let attachedPackData: AttachedAssetPack | null =
		(post.attachedPack as unknown as AttachedAssetPack) || null;
	if (attachedPackData && currentUserId) {
		const packState = await db.query.userAssetPacks
			.findFirst({
				where: and(
					eq(userAssetPacks.userId, currentUserId),
					eq(userAssetPacks.packId, attachedPackData.id)
				)
			})
			.catch(() => null);
		attachedPackData = {
			...attachedPackData,
			isSaved: Boolean(packState?.isSaved),
			isActive: Boolean(packState?.isActive),
			isLiked: Boolean(packState?.isLiked)
		};
	}

	return {
		id: post.id,
		isSystem: Boolean(post.isSystem),
		author: {
			name: post.isSystem ? 'Le serveur' : post.author.name || 'Utilisateur Inconnu',
			id: post.isSystem ? 'server-system-user' : post.author.id,
			username: post.isSystem ? 'serveur' : post.author.username || 'Inconnu',
			avatar: post.isSystem ? null : post.author.image,
			isFollowing
		},
		content: post.content,
		postType: post.postType,
		mediaUrls: post.mediaUrls as CarouselItem[] | null,
		attachedPackId: post.attachedPackId ?? null,
		attachedPack: attachedPackData,
		likesCount: post.likesCount || 0,
		commentsCount: post.commentsCount || 0,
		createdAt: post.createdAt,
		visibility: post.visibility || 'private',
		groupId: post.groupId || null,
		isLiked: Boolean(post.isLiked),
		isHidden: Boolean(post.isHidden),
		tags: tagsMap[post.id] || []
	};
}
