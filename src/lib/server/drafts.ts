/**
 * @module server/drafts
 * @description Service métier pour la gestion des brouillons de publications synchronisés côté serveur
 * (création, mise à jour, listing, lecture, suppression et nettoyage des médias associés).
 */

import { db } from '$lib/server/db';
import { postDrafts, userGroups, iconSets, emojiSets } from '$lib/server/db/schema';
import { and, desc, eq } from 'drizzle-orm';
import type {
	CarouselItem,
	PostDraftDetail,
	PostDraftSummary,
	PostVisibility,
	PublishLayoutItem
} from '$lib/types';
import {
	saveUploadedFile,
	deleteMediaFiles,
	diffRemovedMedia,
	getUserMediaUsage,
	getMediaFileSize,
	formatBytes
} from '$lib/server/media';
import { getInstanceSettings } from '$lib/server/instanceSettings';
import { isValidUuid } from '$lib/utils/validation';

export interface SavePostDraftInput {
	draftId?: string | null;
	authorId: string;
	caption: string | null;
	customTags?: string[];
	removedTags?: string[];
	visibility: PostVisibility;
	groupId?: string | null;
	layout: PublishLayoutItem[];
	files: File[];
	iconSetId?: string | null;
	emojiSetId?: string | null;
}

const VALID_VISIBILITIES: PostVisibility[] = ['public', 'followers', 'group', 'private', 'network'];

function toDraftSummary(row: typeof postDrafts.$inferSelect): PostDraftSummary {
	const items = (row.items as CarouselItem[] | null) || [];
	const mediaItems = items.filter((i) => i.type === 'image' || i.type === 'video');
	const firstMedia = mediaItems[0] || null;
	const firstTextSlide = items.find((i) => i.type === 'text' && i.content.trim().length > 0);
	const rawPreview = (row.caption || firstTextSlide?.content || '').trim();
	const previewText = rawPreview.length > 120 ? `${rawPreview.slice(0, 120)}…` : rawPreview;

	return {
		id: row.id,
		caption: row.caption,
		previewText,
		thumbnailUrl: firstMedia ? firstMedia.poster || firstMedia.content : null,
		thumbnailType: firstMedia ? (firstMedia.type === 'video' ? 'video' : 'image') : null,
		slidesCount: items.length,
		mediaCount: mediaItems.length,
		visibility: row.visibility as PostVisibility,
		hasAttachedPack: Boolean(row.iconSetId || row.emojiSetId),
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString()
	};
}

function toDraftDetail(row: typeof postDrafts.$inferSelect): PostDraftDetail {
	return {
		id: row.id,
		caption: row.caption,
		items: (row.items as CarouselItem[] | null) || [],
		customTags: (row.customTags as string[] | null) || [],
		removedTags: (row.removedTags as string[] | null) || [],
		visibility: row.visibility as PostVisibility,
		groupId: row.groupId || null,
		iconSetId: row.iconSetId || null,
		emojiSetId: row.emojiSetId || null,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString()
	};
}

/**
 * Liste tous les brouillons de l'utilisateur triés du plus récemment modifié au plus ancien.
 */
export async function listUserDrafts(authorId: string): Promise<PostDraftSummary[]> {
	const rows = await db
		.select()
		.from(postDrafts)
		.where(eq(postDrafts.authorId, authorId))
		.orderBy(desc(postDrafts.updatedAt));

	return rows.map(toDraftSummary);
}

/**
 * Récupère le détail complet d'un brouillon appartenant à l'utilisateur.
 */
export async function getUserDraft(
	draftId: string,
	authorId: string
): Promise<PostDraftDetail | null> {
	if (!isValidUuid(draftId)) return null;

	const [row] = await db
		.select()
		.from(postDrafts)
		.where(and(eq(postDrafts.id, draftId), eq(postDrafts.authorId, authorId)))
		.limit(1);

	return row ? toDraftDetail(row) : null;
}

/**
 * Crée un nouveau brouillon ou met à jour un brouillon existant appartenant à l'utilisateur.
 * Valide strictement la propriété des médias existants (anti-IDOR), respecte les quotas
 * et nettoie les fichiers retirés ou orphelins en cas d'erreur.
 */
export async function saveUserDraft(input: SavePostDraftInput): Promise<PostDraftDetail> {
	const {
		draftId,
		authorId,
		caption,
		customTags = [],
		removedTags = [],
		visibility: rawVisibility,
		groupId: rawGroupId,
		layout,
		files,
		iconSetId: rawIconSetId,
		emojiSetId: rawEmojiSetId
	} = input;

	const settings = await getInstanceSettings();
	const safeRawVisibility: PostVisibility = VALID_VISIBILITIES.includes(rawVisibility)
		? rawVisibility
		: 'public';
	const visibility: PostVisibility =
		!settings.privacySettings.isPublicInstance && safeRawVisibility === 'public'
			? settings.privacySettings.defaultPostVisibility !== 'public'
				? settings.privacySettings.defaultPostVisibility
				: 'followers'
			: safeRawVisibility;

	// Validation optionnelle du groupe (si visibilité 'group')
	let validatedGroupId: string | null = null;
	if (visibility === 'group' && rawGroupId && isValidUuid(rawGroupId)) {
		const group = await db.query.userGroups.findFirst({
			where: and(eq(userGroups.id, rawGroupId), eq(userGroups.ownerId, authorId)),
			columns: { id: true }
		});
		if (group) {
			validatedGroupId = group.id;
		}
	}

	// Validation de propriété des packs joints
	let validatedIconSetId: string | null = null;
	if (rawIconSetId && isValidUuid(rawIconSetId)) {
		const ownedIconSet = await db.query.iconSets.findFirst({
			where: and(eq(iconSets.id, rawIconSetId), eq(iconSets.ownerId, authorId)),
			columns: { id: true }
		});
		if (!ownedIconSet) {
			throw new Error("Pack d'icônes introuvable ou non autorisé.");
		}
		validatedIconSetId = ownedIconSet.id;
	}

	let validatedEmojiSetId: string | null = null;
	if (rawEmojiSetId && isValidUuid(rawEmojiSetId)) {
		const ownedEmojiSet = await db.query.emojiSets.findFirst({
			where: and(eq(emojiSets.id, rawEmojiSetId), eq(emojiSets.ownerId, authorId)),
			columns: { id: true }
		});
		if (!ownedEmojiSet) {
			throw new Error("Collection d'emojis introuvable ou non autorisée.");
		}
		validatedEmojiSetId = ownedEmojiSet.id;
	}

	// Chargement du brouillon existant (si mise à jour)
	let existingDraft: typeof postDrafts.$inferSelect | null = null;
	if (draftId && isValidUuid(draftId)) {
		const [found] = await db
			.select()
			.from(postDrafts)
			.where(and(eq(postDrafts.id, draftId), eq(postDrafts.authorId, authorId)))
			.limit(1);
		existingDraft = found || null;
	}

	// Table de vérification anti-IDOR des médias déjà présents dans le brouillon de l'auteur
	const allowedExistingMedia = new Map<string, CarouselItem>();
	if (existingDraft) {
		const existingItems = (existingDraft.items as CarouselItem[] | null) || [];
		for (const item of existingItems) {
			if ((item.type === 'image' || item.type === 'video') && item.content) {
				allowedExistingMedia.set(item.content, item);
			}
		}
	}

	// Vérification du quota utilisateur avant upload de nouveaux fichiers
	const hasIncomingFiles = files.some((f) => (f.size || 0) > 0);
	const usage = hasIncomingFiles ? await getUserMediaUsage(authorId) : null;
	if (usage && usage.totalBytes >= usage.quotaBytes) {
		throw new Error('Quota de stockage atteint.');
	}

	const finalCarousel: CarouselItem[] = [];
	const newlyUploadedMedia: CarouselItem[] = [];
	let fileIndex = 0;
	let compressedBatchBytes = 0;

	try {
		for (const item of layout || []) {
			if (item.type === 'text') {
				finalCarousel.push({
					type: 'text',
					content: item.text || '',
					align: item.align
				});
			} else if (item.type === 'media') {
				const file = files[fileIndex++];
				if (!file || file.size === 0) continue;

				const saved = await saveUploadedFile(file, {
					videoCrop: item.videoCrop,
					videoTrim: item.videoTrim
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
				const verified = allowedExistingMedia.get(item.url);
				if (!verified) {
					throw new Error('Média existant introuvable ou non autorisé dans ce brouillon.');
				}
				finalCarousel.push(verified);
			}
		}

		const hasContent =
			Boolean(caption?.trim()) ||
			Boolean(validatedIconSetId) ||
			Boolean(validatedEmojiSetId) ||
			finalCarousel.some((i) => i.type !== 'text' || i.content.trim().length > 0);

		if (!hasContent) {
			throw new Error('Le brouillon ne peut pas être vide.');
		}

		const cleanCustomTags = Array.from(
			new Set(customTags.map((t) => t.trim().toLowerCase()).filter(Boolean))
		);
		const cleanRemovedTags = Array.from(
			new Set(removedTags.map((t) => t.trim().toLowerCase()).filter(Boolean))
		);

		let savedRow: typeof postDrafts.$inferSelect;
		if (existingDraft) {
			const [updated] = await db
				.update(postDrafts)
				.set({
					caption: caption?.trim() || null,
					items: finalCarousel,
					customTags: cleanCustomTags,
					removedTags: cleanRemovedTags,
					visibility,
					groupId: validatedGroupId,
					iconSetId: validatedIconSetId,
					emojiSetId: validatedEmojiSetId,
					updatedAt: new Date()
				})
				.where(and(eq(postDrafts.id, existingDraft.id), eq(postDrafts.authorId, authorId)))
				.returning();
			savedRow = updated;

			// Nettoyer sur disque les anciens médias retirés ou remplacés du brouillon
			const previousItems = (existingDraft.items as CarouselItem[] | null) || [];
			const removedMedia = diffRemovedMedia(previousItems, finalCarousel);
			if (removedMedia.length > 0) {
				await deleteMediaFiles(removedMedia);
			}
		} else {
			const [created] = await db
				.insert(postDrafts)
				.values({
					authorId,
					caption: caption?.trim() || null,
					items: finalCarousel,
					customTags: cleanCustomTags,
					removedTags: cleanRemovedTags,
					visibility,
					groupId: validatedGroupId,
					iconSetId: validatedIconSetId,
					emojiSetId: validatedEmojiSetId
				})
				.returning();
			savedRow = created;
		}

		return toDraftDetail(savedRow);
	} catch (err) {
		// Rollback uniquement des nouveaux fichiers écrits pendant cette requête
		if (newlyUploadedMedia.length > 0) {
			await deleteMediaFiles(newlyUploadedMedia);
		}
		throw err;
	}
}

/**
 * Supprime un brouillon appartenant à l'utilisateur et purge ses fichiers médias du disque.
 */
export async function deleteUserDraft(draftId: string, authorId: string): Promise<boolean> {
	if (!isValidUuid(draftId)) return false;

	const [deleted] = await db
		.delete(postDrafts)
		.where(and(eq(postDrafts.id, draftId), eq(postDrafts.authorId, authorId)))
		.returning();

	if (!deleted) return false;

	const items = (deleted.items as CarouselItem[] | null) || [];
	if (items.length > 0) {
		await deleteMediaFiles(items);
	}

	return true;
}
