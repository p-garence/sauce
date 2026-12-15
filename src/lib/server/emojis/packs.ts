/**
 * @module server/emojis/packs
 * @description CRUD et publication des collections d'emojis personnalisés.
 */

import { db } from '$lib/server/db';
import { emojiSets, userSavedEmojiSets, user as userTable, posts } from '$lib/server/db/schema';
import { eq, and, desc, ne, or, sql } from 'drizzle-orm';
import { createPost } from '$lib/server/posts/crud';
import type { EmojiItem } from '$lib/types';
import { cleanEmojiToken } from '$lib/emojis';
import { isValidAssetUrl, sanitizePackName } from '../customPacks/common';

function sanitizeEmojiList(rawEmojis: EmojiItem[] | undefined): EmojiItem[] {
	if (!Array.isArray(rawEmojis)) return [];
	const cleaned: EmojiItem[] = [];
	const slice = rawEmojis.slice(0, 100);
	for (let idx = 0; idx < slice.length; idx++) {
		const e = slice[idx];
		if (!e || !isValidAssetUrl(e.url)) continue;
		const safeId =
			typeof e.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(e.id)
				? e.id
				: `em_${Date.now()}_${idx}`;
		cleaned.push({
			id: safeId,
			name: cleanEmojiToken(e.name, 30) || `emoji_${idx + 1}`,
			url: e.url
		});
	}
	return cleaned;
}

/**
 * Récupère un set d'emojis par son identifiant avec les infos du propriétaire.
 *
 * @param id Identifiant du set d'emojis
 */
export async function getEmojiSetById(id: string) {
	return await db.query.emojiSets.findFirst({
		where: eq(emojiSets.id, id),
		with: {
			owner: {
				columns: { id: true, username: true, name: true, image: true }
			}
		}
	});
}

/**
 * Crée un nouveau set d'emojis pour un utilisateur.
 *
 * @param userId Identifiant du créateur
 * @param data Données du set
 */
export async function createEmojiSet(
	userId: string,
	data: {
		name: string;
		description?: string;
		emojis?: EmojiItem[];
		favoriteEmojiIds?: string[];
	}
) {
	const trimmedName = sanitizePackName(data.name, "Le nom de la collection d'emojis est requis.");

	const cleanEmojis = sanitizeEmojiList(data.emojis);
	if (cleanEmojis.length === 0) {
		throw new Error("La collection d'émojis doit contenir au moins un émoji valide.");
	}

	const defaultFavs =
		data.favoriteEmojiIds && data.favoriteEmojiIds.length > 0
			? data.favoriteEmojiIds.slice(0, 6)
			: cleanEmojis.slice(0, 6).map((e) => e.id);

	const [created] = await db
		.insert(emojiSets)
		.values({
			ownerId: userId,
			name: trimmedName,
			description: data.description?.trim() || null,
			emojis: cleanEmojis,
			favoriteEmojiIds: defaultFavs
		})
		.returning();

	// Activer automatiquement la nouvelle collection dans les collections actives de l'utilisateur
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { activeEmojiSetId: true, activeEmojiSetIds: true }
	});
	if (currentUser) {
		const existingActive = (currentUser.activeEmojiSetIds as string[]) || [];
		if (!existingActive.includes(created.id)) {
			await db
				.update(userTable)
				.set({
					activeEmojiSetIds: [...existingActive, created.id],
					activeEmojiSetId: currentUser.activeEmojiSetId || created.id
				})
				.where(eq(userTable.id, userId));
		}
	}

	return created;
}

/**
 * Met à jour le nom, la description, la liste d'emojis ou les favoris d'une collection possédée.
 */
export async function updateEmojiSet(
	userId: string,
	id: string,
	data: {
		name?: string;
		description?: string;
		emojis?: EmojiItem[];
		favoriteEmojiIds?: string[];
	}
) {
	const existing = await db.query.emojiSets.findFirst({
		where: and(eq(emojiSets.id, id), eq(emojiSets.ownerId, userId))
	});

	if (!existing) {
		throw new Error("Collection d'emojis introuvable ou non autorisée.");
	}

	const updatePayload: Partial<typeof emojiSets.$inferInsert> = {};
	if (data.name !== undefined) {
		const trimmed = data.name.trim();
		if (!trimmed) throw new Error('Le nom ne peut pas être vide.');
		updatePayload.name = trimmed.slice(0, 50);
	}
	if (data.description !== undefined) {
		updatePayload.description = data.description?.trim() || null;
	}
	if (data.emojis !== undefined) {
		const cleanEmojis = sanitizeEmojiList(data.emojis);
		if (cleanEmojis.length === 0) {
			throw new Error("La collection d'émojis doit contenir au moins un émoji valide.");
		}
		updatePayload.emojis = cleanEmojis;
	}
	if (data.favoriteEmojiIds !== undefined) {
		updatePayload.favoriteEmojiIds = data.favoriteEmojiIds.slice(0, 6);
	}

	const [updated] = await db
		.update(emojiSets)
		.set(updatePayload)
		.where(eq(emojiSets.id, id))
		.returning();

	return updated;
}

/**
 * Supprime une collection d'emojis (soft-delete si encore référencée par d'autres utilisateurs ou posts).
 */
export async function deleteEmojiSet(userId: string, id: string) {
	const existing = await db.query.emojiSets.findFirst({
		where: and(eq(emojiSets.id, id), eq(emojiSets.ownerId, userId))
	});

	if (!existing) {
		throw new Error("Collection d'emojis introuvable ou non autorisée.");
	}

	// Désactiver chez l'utilisateur propriétaire
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { activeEmojiSetId: true, activeEmojiSetIds: true }
	});

	if (user) {
		const updatedActiveIds = ((user.activeEmojiSetIds as string[]) || []).filter(
			(sId) => sId !== id
		);
		await db
			.update(userTable)
			.set({
				activeEmojiSetIds: updatedActiveIds,
				activeEmojiSetId:
					user.activeEmojiSetId === id ? updatedActiveIds[0] || null : user.activeEmojiSetId
			})
			.where(eq(userTable.id, userId));
	}

	// Vérifier si cette collection est toujours présente dans la bibliothèque d'au moins un autre utilisateur ou un post
	const [otherUserSaved, otherUserActive, postRef] = await Promise.all([
		db.query.userSavedEmojiSets.findFirst({
			where: and(eq(userSavedEmojiSets.emojiSetId, id), ne(userSavedEmojiSets.userId, userId))
		}),
		db.query.user.findFirst({
			where: and(
				or(
					eq(userTable.activeEmojiSetId, id),
					sql`${userTable.activeEmojiSetIds}::jsonb @> ${JSON.stringify([id])}::jsonb`
				),
				ne(userTable.id, userId)
			)
		}),
		db.query.posts.findFirst({
			where: eq(posts.emojiSetId, id)
		})
	]);

	const isKeptInAnotherLibrary = Boolean(
		otherUserSaved || otherUserActive || postRef || existing.isInstanceDefault
	);

	if (isKeptInAnotherLibrary) {
		// Tant qu'elle est dans la bibliothèque de quelqu'un d'autre ou liée à un post, on la conserve mais on la marque supprimée par l'auteur
		const [updated] = await db
			.update(emojiSets)
			.set({ isDeletedByOwner: true, isPublished: false })
			.where(eq(emojiSets.id, id))
			.returning();

		return updated;
	}

	// Si plus personne ne l'a dans sa bibliothèque, suppression définitive : les emojis disparaissent aussi
	const [deleted] = await db.delete(emojiSets).where(eq(emojiSets.id, id)).returning();
	return deleted;
}

/**
 * Publie une collection d'emojis et crée une publication dédiée sur le flux.
 */
export async function publishEmojiSet(userId: string, emojiSetId: string, content?: string) {
	const set = await db.query.emojiSets.findFirst({
		where: eq(emojiSets.id, emojiSetId),
		with: {
			owner: {
				columns: { id: true, username: true, name: true, image: true }
			}
		}
	});

	if (!set) {
		throw new Error("Collection d'emojis introuvable.");
	}

	if (set.isDeletedByOwner) {
		throw new Error(
			"Cette collection a été supprimée par son créateur d'origine et ne peut plus être publiée."
		);
	}

	const isOwner = set.ownerId === userId;
	if (!isOwner) {
		if (!set.isPublished) {
			throw new Error("Seul le créateur peut publier cette collection d'emojis.");
		}
		const savedRel = await db.query.userSavedEmojiSets.findFirst({
			where: and(
				eq(userSavedEmojiSets.userId, userId),
				eq(userSavedEmojiSets.emojiSetId, emojiSetId)
			)
		});
		if (!savedRel) {
			throw new Error(
				'Vous devez avoir ajouté cette collection à votre bibliothèque pour pouvoir la partager.'
			);
		}
	}

	if (!set.isPublished && isOwner) {
		await db.update(emojiSets).set({ isPublished: true }).where(eq(emojiSets.id, emojiSetId));
	}

	const defaultContent = isOwner
		? `Voici mes emojis personnalisés : **${set.name}** !`
		: `Je vous partage la collection d'emojis **${set.name}** créée par @${set.owner?.username || 'un membre'} !`;

	const post = await createPost({
		authorId: userId,
		content: content || defaultContent,
		mediaUrls: [],
		postType: 'emoji_set',
		emojiSetId,
		visibility: 'public'
	});

	return { post, emojiSet: { ...set, isPublished: true } };
}

/**
 * Récupère un pack d'émojis appartenant à l'utilisateur donné (avec son propriétaire).
 */
export async function getOwnedEmojiSetById(emojiSetId: string, ownerId: string) {
	return db.query.emojiSets.findFirst({
		where: and(eq(emojiSets.id, emojiSetId), eq(emojiSets.ownerId, ownerId)),
		with: {
			owner: { columns: { id: true, username: true, name: true, image: true } }
		}
	});
}

/**
 * Récupère tous les packs d'émojis actifs (non supprimés) créés par un utilisateur.
 */
export async function getUserOwnedEmojiSets(ownerId: string) {
	return db.query.emojiSets.findMany({
		where: and(eq(emojiSets.ownerId, ownerId), eq(emojiSets.isDeletedByOwner, false)),
		with: {
			owner: { columns: { id: true, username: true, name: true, image: true } }
		}
	});
}

/**
 * Récupère toutes les collections d'émojis publiées et non supprimées, triées de la plus récente à la plus ancienne.
 */
export async function getPublishedEmojiSets() {
	return db.query.emojiSets.findMany({
		where: and(eq(emojiSets.isPublished, true), eq(emojiSets.isDeletedByOwner, false)),
		with: {
			owner: {
				columns: { id: true, username: true, name: true, image: true }
			}
		},
		orderBy: [desc(emojiSets.createdAt)]
	});
}
