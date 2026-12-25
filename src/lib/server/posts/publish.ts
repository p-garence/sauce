/**
 * @module server/posts/publish
 * @description Création orchestrée et mise à jour des publications (fichiers, quotas, layout, packs, tags).
 */

import { db } from '#lib/server/db/index.ts';
import { posts, postDrafts, userGroups, assetPacks } from '#lib/server/db/schema/index.ts';
import { and, eq } from 'drizzle-orm';
import type {
	CarouselItem,
	PostVisibility,
	PostType,
	PublishLayoutItem,
	VideoCropRect,
	VideoTrimRange
} from '#lib/types/index.ts';
import {
	saveUploadedFile,
	deleteMediaFiles,
	diffRemovedMedia,
	getUserMediaUsage,
	getMediaFileSize,
	formatBytes
} from '#lib/server/media/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { syncPostTags, extractTags } from '#lib/server/tags.ts';
import { notifyMentions } from '#lib/server/mentions.ts';
import {
	deliverPostDeleteToRemoteFollowers,
	deliverPostUpsertToRemoteFollowers,
	isFederatablePostVisibility
} from '#lib/server/federation/index.ts';
import { notifyRecoPostUpsert } from '#lib/server/reco/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import { createPost } from './crud';

export interface PublishPostInput {
	authorId: string;
	caption: string | null;
	explicitTags?: string[];
	visibility: PostVisibility;
	groupId?: string | null;
	layout: PublishLayoutItem[];
	files: File[];
	attachedPackId?: string | null;
	draftId?: string | null;
}

/**
 * Orchestre la publication complète d'un post utilisateur :
 * validation des permissions de groupe, vérification des quotas de stockage de l'utilisateur,
 * traitement et enregistrement sur disque des fichiers médias (images/vidéos),
 * et persistance du post avec ses slides textuelles et médias.
 *
 * En cas d'erreur lors de l'insertion, les fichiers médias fraîchement écrits sont nettoyés.
 *
 * @param input - Données du formulaire de publication (auteur, visibilité, slides, fichiers File)
 * @throws Error si quota dépassé, groupe non autorisé, ou layout vide
 * @returns Le post créé
 */
export async function publishPost(input: PublishPostInput) {
	const {
		authorId,
		caption,
		explicitTags,
		visibility: rawVisibility,
		groupId,
		layout,
		files,
		attachedPackId,
		draftId
	} = input;

	const validStandardVisibilities = ['public', 'followers', 'group', 'private', 'network'];
	if (!validStandardVisibilities.includes(rawVisibility)) {
		throw new Error('Problème avec la visibilité');
	}

	const settings = await getInstanceSettings();
	const visibility: PostVisibility =
		!settings.privacySettings.isPublicInstance && rawVisibility === 'public'
			? settings.privacySettings.defaultPostVisibility !== 'public'
				? settings.privacySettings.defaultPostVisibility
				: 'followers'
			: rawVisibility;

	if (visibility === 'group') {
		if (!groupId) {
			throw new Error('Veuillez spécifier un groupe valide');
		}
		const group = await db.query.userGroups.findFirst({
			where: and(eq(userGroups.id, groupId), eq(userGroups.ownerId, authorId))
		});
		if (!group) {
			throw new Error('Groupe introuvable ou non autorisé');
		}
	}

	if ((!layout || layout.length === 0) && !attachedPackId) {
		throw new Error('Le post ne peut pas être vide.');
	}

	let ownedAttachedPack: { id: string; kind: string } | null = null;
	if (attachedPackId) {
		const foundPack = await db.query.assetPacks.findFirst({
			where: and(
				eq(assetPacks.id, attachedPackId),
				eq(assetPacks.ownerId, authorId),
				eq(assetPacks.isDeletedByOwner, false)
			),
			columns: { id: true, kind: true, sourceDomain: true }
		});
		if (!foundPack || foundPack.sourceDomain !== null) {
			throw new Error('Pack introuvable ou non autorisé.');
		}
		ownedAttachedPack = foundPack;
	}

	// Chargement du brouillon source (si publication depuis un brouillon serveur)
	let sourceDraft: typeof postDrafts.$inferSelect | null = null;
	const allowedDraftMedia = new Map<string, CarouselItem>();
	if (draftId && isValidUuid(draftId)) {
		const [found] = await db
			.select()
			.from(postDrafts)
			.where(and(eq(postDrafts.id, draftId), eq(postDrafts.authorId, authorId)))
			.limit(1);
		if (found) {
			sourceDraft = found;
			const draftItems = (found.items as CarouselItem[] | null) || [];
			for (const item of draftItems) {
				if ((item.type === 'image' || item.type === 'video') && item.content) {
					allowedDraftMedia.set(item.content, item);
				}
			}
		}
	}

	// Vérification du quota utilisateur (avant / après compression)
	const hasIncomingFiles = files.some((f) => (f.size || 0) > 0);
	const usage = hasIncomingFiles ? await getUserMediaUsage(authorId) : null;
	if (usage && usage.totalBytes >= usage.quotaBytes) {
		throw new Error('Quota de stockage atteint.');
	}

	// Reconstruction du carrousel et traitement des médias
	const finalCarousel: CarouselItem[] = [];
	const newlyUploadedMedia: CarouselItem[] = [];
	let fileIndex = 0;
	let compressedBatchBytes = 0;

	try {
		for (const item of layout || []) {
			if (item.type === 'text') {
				finalCarousel.push({
					type: 'text',
					content: item.text,
					align: item.align
				});
			} else if (item.type === 'media') {
				const file = files[fileIndex++];
				if (!file || file.size === 0) continue;

				const saved = await saveUploadedFile(file, {
					videoCrop: item.videoCrop,
					videoTrim: item.videoTrim,
					videoMuted: Boolean(item.videoMuted)
				});
				finalCarousel.push(saved);
				newlyUploadedMedia.push(saved);

				if (usage) {
					compressedBatchBytes += await getMediaFileSize(saved.content);
					if (usage.totalBytes + compressedBatchBytes > usage.quotaBytes) {
						const remaining = Math.max(0, usage.quotaBytes - usage.totalBytes);
						throw new Error(
							`Quota de stockage dépassé après compression. Espace restant : ${formatBytes(remaining)}.`
						);
					}
				}
			} else if (item.type === 'existing_media') {
				const verified = allowedDraftMedia.get(item.url);
				if (!verified) {
					throw new Error('Média existant introuvable ou non autorisé pour cette publication.');
				}
				finalCarousel.push(verified);
			}
		}

		let postType: PostType | undefined = undefined;
		if (finalCarousel.length === 0) {
			if (ownedAttachedPack?.kind === 'icon') postType = 'icon_set';
			else if (ownedAttachedPack?.kind === 'emoji') postType = 'emoji_set';
		}

		const post = await createPost({
			authorId,
			content: caption,
			mediaUrls: finalCarousel,
			postType,
			attachedPackId: ownedAttachedPack?.id || null,
			visibility,
			groupId: visibility === 'group' ? groupId : null,
			tags: explicitTags
		});

		if (ownedAttachedPack) {
			await db
				.update(assetPacks)
				.set({ isPublished: true })
				.where(and(eq(assetPacks.id, ownedAttachedPack.id), eq(assetPacks.ownerId, authorId)));
		}

		// Si le post provenait d'un brouillon, supprimer le brouillon (en conservant les médias transférés au post)
		if (sourceDraft) {
			await db
				.delete(postDrafts)
				.where(and(eq(postDrafts.id, sourceDraft.id), eq(postDrafts.authorId, authorId)));

			const previousDraftItems = (sourceDraft.items as CarouselItem[] | null) || [];
			const unusedDraftMedia = diffRemovedMedia(previousDraftItems, finalCarousel);
			if (unusedDraftMedia.length > 0) {
				await deleteMediaFiles(unusedDraftMedia);
			}
		}

		// Livraison asynchrone vers les instances ayant des abonnés distants acceptés
		void deliverPostUpsertToRemoteFollowers(post.id).catch((err) =>
			console.error('[Federation] Erreur PostUpsert (création):', err)
		);
		void notifyRecoPostUpsert(post.id).catch((err) =>
			console.warn('[Reco] Erreur synchro création post:', err)
		);

		return post;
	} catch (err) {
		// Rollback physique uniquement des fichiers fraîchement uploadés (jamais ceux du brouillon)
		if (newlyUploadedMedia.length > 0) {
			await deleteMediaFiles(newlyUploadedMedia);
		}
		throw err;
	}
}

export interface UpdatePublishedPostInput {
	postId: string;
	authorId: string;
	caption?: string | null;
	explicitTags?: string[];
	visibility?: string | null;
	groupId?: string | null;
	layout?: Array<{
		type: 'text' | 'image' | 'video' | 'media';
		text?: string;
		content?: string;
		align?: 'left' | 'center' | 'right';
		videoCrop?: VideoCropRect | null;
		videoTrim?: VideoTrimRange | null;
		videoMuted?: boolean;
	}>;
	files?: File[];
	attachedPackId?: string | null;
}

/**
 * Met à jour une publication existante : validation de la propriété, des quotas,
 * des packs d'icônes/émojis, du groupe, traitement des nouveaux fichiers médias,
 * mise à jour DB, synchronisation des tags/mentions et nettoyage des anciens fichiers retirés.
 *
 * @param input Données de modification du post
 * @throws Error si le post est introuvable, non autorisé, ou données invalides
 */
export async function updatePublishedPost(input: UpdatePublishedPostInput) {
	const {
		postId,
		authorId,
		caption,
		explicitTags = [],
		visibility: rawVisibility,
		groupId: rawGroupId,
		layout = [],
		files = [],
		attachedPackId: rawAttachedPackId
	} = input;

	const existingPost = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), eq(posts.authorId, authorId))
	});

	if (!existingPost) {
		throw new Error('Post introuvable');
	}
	if (existingPost.sourceDomain) {
		throw new Error('Modification non autorisée sur un post distant');
	}

	let ownedAttachedPack: { id: string; kind: string } | null = null;
	if (rawAttachedPackId) {
		const foundPack = await db.query.assetPacks.findFirst({
			where: and(
				eq(assetPacks.id, rawAttachedPackId),
				eq(assetPacks.ownerId, authorId),
				eq(assetPacks.isDeletedByOwner, false)
			),
			columns: { id: true, kind: true, sourceDomain: true }
		});
		if (!foundPack || foundPack.sourceDomain !== null) {
			throw new Error('Pack introuvable ou non autorisé.');
		}
		ownedAttachedPack = foundPack;
	}

	const settings = await getInstanceSettings();
	const validVisibilities = ['public', 'network', 'followers', 'private', 'group'] as const;
	let visibility = (validVisibilities as readonly string[]).includes(rawVisibility || '')
		? (rawVisibility as 'public' | 'network' | 'followers' | 'private' | 'group')
		: existingPost.visibility;

	if (
		!settings.privacySettings.isPublicInstance &&
		visibility === 'public' &&
		existingPost.visibility !== 'public'
	) {
		visibility =
			settings.privacySettings.defaultPostVisibility !== 'public'
				? settings.privacySettings.defaultPostVisibility
				: 'followers';
	}

	const resolvedGroupId = rawGroupId?.trim() || existingPost.groupId || null;

	if (visibility === 'group') {
		if (!resolvedGroupId) {
			throw new Error('Groupe requis pour cette visibilité.');
		}
		const group = await db.query.userGroups.findFirst({
			where: and(eq(userGroups.id, resolvedGroupId), eq(userGroups.ownerId, authorId))
		});
		if (!group) {
			throw new Error('Groupe non autorisé.');
		}
	}

	// Vérification quota pour les nouveaux fichiers ajoutés
	const hasIncomingFiles = files.some((f) => (f.size || 0) > 0);
	const usage = hasIncomingFiles ? await getUserMediaUsage(authorId) : null;
	if (usage && usage.totalBytes >= usage.quotaBytes) {
		throw new Error('Quota de stockage atteint.');
	}

	// Liste blanche des médias appartenant déjà à ce post
	const existingMediaItems = (existingPost.mediaUrls as CarouselItem[] | null) || [];
	const existingMediaByUrl = new Map(
		existingMediaItems
			.filter((m) => m.type === 'image' || m.type === 'video')
			.map((m) => [m.content, m])
	);

	const finalCarousel: CarouselItem[] = [];
	const newlySavedMedia: CarouselItem[] = [];
	let fileIndex = 0;
	let compressedBatchBytes = 0;

	try {
		for (const item of layout) {
			if (item.type === 'text') {
				const textVal = (item.content || item.text || '').trim();
				if (textVal || !rawAttachedPackId) {
					finalCarousel.push({
						type: 'text',
						content: item.content || item.text || '',
						align: item.align
					});
				}
			} else if (item.content && item.content.startsWith('/media/')) {
				const existingItem = existingMediaByUrl.get(item.content);
				if (!existingItem) {
					throw new Error('Média existant non autorisé.');
				}
				finalCarousel.push({
					type: item.type as 'image' | 'video',
					content: item.content,
					...(existingItem.poster ? { poster: existingItem.poster } : {})
				});
			} else if (item.type === 'media' || !item.content) {
				const file = files[fileIndex++];
				if (file && file.size > 0) {
					const saved = await saveUploadedFile(file, {
						videoCrop: item.videoCrop ?? null,
						videoTrim: item.videoTrim ?? null,
						videoMuted: Boolean(item.videoMuted)
					});
					newlySavedMedia.push(saved);
					finalCarousel.push(saved);

					if (usage) {
						compressedBatchBytes += await getMediaFileSize(saved.content);
						if (usage.totalBytes + compressedBatchBytes > usage.quotaBytes) {
							const remaining = Math.max(0, usage.quotaBytes - usage.totalBytes);
							throw new Error(
								`Quota de stockage dépassé après compression. Espace restant : ${formatBytes(remaining)}.`
							);
						}
					}
				}
			}
		}
	} catch (err) {
		await deleteMediaFiles(newlySavedMedia);
		throw err;
	}

	if (finalCarousel.length === 0 && !rawAttachedPackId) {
		throw new Error('Le post ne peut pas être vide.');
	}

	const hasVideo = finalCarousel.some((i) => i.type === 'video');
	const hasImage = finalCarousel.some((i) => i.type === 'image');
	let postType: 'text' | 'image' | 'video' | 'carousel' | 'icon_set' | 'emoji_set' = 'text';
	if (finalCarousel.length > 1) postType = 'carousel';
	else if (hasVideo) postType = 'video';
	else if (hasImage) postType = 'image';
	else if (finalCarousel.length === 1) postType = 'text';
	else if (ownedAttachedPack?.kind === 'icon') postType = 'icon_set';
	else if (ownedAttachedPack?.kind === 'emoji') postType = 'emoji_set';

	await db
		.update(posts)
		.set({
			content: caption ? caption.trim() : null,
			mediaUrls: finalCarousel,
			postType,
			attachedPackId: ownedAttachedPack?.id || null,
			visibility,
			groupId: visibility === 'group' ? resolvedGroupId : null,
			isFederated: visibility === 'public'
		})
		.where(and(eq(posts.id, postId), eq(posts.authorId, authorId)));

	if (ownedAttachedPack) {
		await db
			.update(assetPacks)
			.set({ isPublished: true })
			.where(and(eq(assetPacks.id, ownedAttachedPack.id), eq(assetPacks.ownerId, authorId)));
	}

	const textSlides = finalCarousel
		.filter((m) => m.type === 'text')
		.map((m) => m.content)
		.join(' ');
	const combinedText = `${caption || ''} ${textSlides}`;
	const extractedTags = extractTags(combinedText);
	const allTags = Array.from(new Set([...explicitTags, ...extractedTags]));
	await syncPostTags(postId, allTags);

	await notifyMentions({
		actorId: authorId,
		text: combinedText,
		entityId: postId,
		context: 'post'
	});

	// Nettoyage disque des médias supprimés
	const removedMedia = diffRemovedMedia(
		existingPost.mediaUrls as CarouselItem[] | null,
		finalCarousel
	);
	await deleteMediaFiles(removedMedia);

	// Propagation fédérée (mise à jour ou retrait si la visibilité devient locale/privée)
	if (isFederatablePostVisibility(visibility)) {
		void deliverPostUpsertToRemoteFollowers(postId).catch((err) =>
			console.error('[Federation] Erreur PostUpsert (édition):', err)
		);
	} else if (isFederatablePostVisibility(existingPost.visibility)) {
		void deliverPostDeleteToRemoteFollowers({ postId, authorId }).catch((err) =>
			console.error('[Federation] Erreur PostDelete (changement visibilité):', err)
		);
	}
	void notifyRecoPostUpsert(postId).catch((err) =>
		console.warn('[Reco] Erreur synchro édition post:', err)
	);

	return { success: true, id: postId };
}
