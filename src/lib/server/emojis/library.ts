/**
 * @module server/emojis/library
 * @description Bibliothèque personnelle d'emojis, sauvegarde de collections, activation et résolution active.
 */

import { db } from '$lib/server/db';
import { emojiSets, userSavedEmojiSets, user as userTable, posts } from '$lib/server/db/schema';
import { eq, and, desc, inArray, or, sql } from 'drizzle-orm';
import type { EmojiItem } from '$lib/types';
import { getInstanceDefaultEmojiSets } from '../instanceSettings';
import { getCached, setCached } from '$lib/server/cache';

/**
 * Récupère la bibliothèque d'emojis complète pour un utilisateur (sets possédés, sauvegardés, par défaut, actifs).
 *
 * @param userId Identifiant de l'utilisateur
 */
export async function getUserEmojiLibrary(userId: string) {
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: {
			activeEmojiSetId: true,
			activeEmojiSetIds: true,
			disabledEmojiSetIds: true,
			favoriteEmojiIds: true
		}
	});

	const owned = await db.query.emojiSets.findMany({
		where: and(eq(emojiSets.ownerId, userId), eq(emojiSets.isDeletedByOwner, false)),
		with: {
			owner: {
				columns: { id: true, username: true, name: true, image: true }
			}
		},
		orderBy: [desc(emojiSets.createdAt)]
	});

	// Nettoie d'office tout doublon : un utilisateur ne doit pas avoir son propre set dans saved
	if (owned.length > 0) {
		const ownedIds = owned.map((o) => o.id);
		await db
			.delete(userSavedEmojiSets)
			.where(
				and(eq(userSavedEmojiSets.userId, userId), inArray(userSavedEmojiSets.emojiSetId, ownedIds))
			)
			.catch(() => {});
	}

	const savedRelations = await db.query.userSavedEmojiSets.findMany({
		where: eq(userSavedEmojiSets.userId, userId),
		with: {
			emojiSet: {
				with: {
					owner: {
						columns: { id: true, username: true, name: true, image: true }
					}
				}
			}
		},
		orderBy: [desc(userSavedEmojiSets.savedAt)]
	});

	const saved = savedRelations
		.map((r) => r.emojiSet)
		.filter((s): s is NonNullable<typeof s> => Boolean(s) && s.ownerId !== userId);

	let activeEmojiSetIds = (currentUser?.activeEmojiSetIds as string[]) || [];
	if (activeEmojiSetIds.length === 0 && currentUser?.activeEmojiSetId) {
		activeEmojiSetIds = [currentUser.activeEmojiSetId];
	}

	const instanceDefaultSets = await getInstanceDefaultEmojiSets();
	const disabledEmojiSetIds = (currentUser?.disabledEmojiSetIds as string[]) || [];

	return {
		owned,
		saved,
		instanceDefaultSets,
		disabledEmojiSetIds,
		activeEmojiSetId: currentUser?.activeEmojiSetId || null,
		activeEmojiSetIds,
		favoriteEmojiIds: (currentUser?.favoriteEmojiIds as string[]) || []
	};
}

/**
 * Ajoute ou retire une collection d'emojis dans la bibliothèque sauvegardée d'un utilisateur.
 */
export async function toggleSaveEmojiSet(userId: string, emojiSetId: string) {
	const set = await db.query.emojiSets.findFirst({
		where: eq(emojiSets.id, emojiSetId)
	});
	if (!set) {
		throw new Error("Collection d'emojis introuvable.");
	}

	if (set.ownerId === userId && !set.isDeletedByOwner) {
		throw new Error(
			"Vous êtes le créateur de cette collection d'emojis, elle fait déjà partie de votre bibliothèque."
		);
	}

	const existingSave = await db.query.userSavedEmojiSets.findFirst({
		where: and(eq(userSavedEmojiSets.userId, userId), eq(userSavedEmojiSets.emojiSetId, emojiSetId))
	});

	if (existingSave) {
		await db
			.delete(userSavedEmojiSets)
			.where(
				and(eq(userSavedEmojiSets.userId, userId), eq(userSavedEmojiSets.emojiSetId, emojiSetId))
			);

		// Si présente dans ses sets actifs, on la désactive aussi
		const user = await db.query.user.findFirst({
			where: eq(userTable.id, userId),
			columns: { activeEmojiSetId: true, activeEmojiSetIds: true }
		});
		if (user) {
			const updatedActiveIds = ((user.activeEmojiSetIds as string[]) || []).filter(
				(id) => id !== emojiSetId
			);
			await db
				.update(userTable)
				.set({
					activeEmojiSetIds: updatedActiveIds,
					activeEmojiSetId:
						user.activeEmojiSetId === emojiSetId
							? updatedActiveIds[0] || null
							: user.activeEmojiSetId
				})
				.where(eq(userTable.id, userId));
		}

		// Si le créateur original l'avait déjà supprimée et que plus personne ne la garde dans sa bibliothèque, on la supprime définitivement
		if (set.isDeletedByOwner) {
			const [remainingSave, remainingActive, postRef] = await Promise.all([
				db.query.userSavedEmojiSets.findFirst({
					where: eq(userSavedEmojiSets.emojiSetId, emojiSetId)
				}),
				db.query.user.findFirst({
					where: or(
						eq(userTable.activeEmojiSetId, emojiSetId),
						sql`${userTable.activeEmojiSetIds}::jsonb @> ${JSON.stringify([emojiSetId])}::jsonb`
					)
				}),
				db.query.posts.findFirst({
					where: eq(posts.emojiSetId, emojiSetId)
				})
			]);

			if (!remainingSave && !remainingActive && !postRef && !set.isInstanceDefault) {
				await db.delete(emojiSets).where(eq(emojiSets.id, emojiSetId));
			}
		}

		return { saved: false };
	} else {
		if (set.isDeletedByOwner) {
			throw new Error(
				'Cette collection a été supprimée par son créateur et ne peut plus être ajoutée.'
			);
		}
		if (!set.isPublished && !set.isInstanceDefault && set.ownerId !== userId) {
			throw new Error(
				"Cette collection d'emojis est privée et ne peut pas être ajoutée à votre bibliothèque."
			);
		}

		await db
			.insert(userSavedEmojiSets)
			.values({
				userId,
				emojiSetId
			})
			.onConflictDoNothing();

		// Activer automatiquement le pack dans les sets actifs de l'utilisateur quand il l'ajoute
		const user = await db.query.user.findFirst({
			where: eq(userTable.id, userId),
			columns: { activeEmojiSetId: true, activeEmojiSetIds: true }
		});
		if (user) {
			const activeIds = (user.activeEmojiSetIds as string[]) || [];
			if (!activeIds.includes(emojiSetId)) {
				const nextActive = [...activeIds, emojiSetId];
				await db
					.update(userTable)
					.set({
						activeEmojiSetIds: nextActive,
						activeEmojiSetId: user.activeEmojiSetId || emojiSetId
					})
					.where(eq(userTable.id, userId));
			}
		}

		return { saved: true, isActive: true };
	}
}

/**
 * Active ou désactive une collection d'emojis dans le sélecteur d'un utilisateur.
 */
export async function toggleActiveEmojiSet(
	userId: string,
	emojiSetId: string,
	shouldActivate?: boolean
) {
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { activeEmojiSetId: true, activeEmojiSetIds: true }
	});
	if (!user) {
		throw new Error('Utilisateur non trouvé');
	}

	let currentActiveIds = (user.activeEmojiSetIds as string[]) || [];
	if (currentActiveIds.length === 0 && user.activeEmojiSetId) {
		currentActiveIds = [user.activeEmojiSetId];
	}

	const isCurrentlyActive = currentActiveIds.includes(emojiSetId);
	const willActivate = shouldActivate !== undefined ? shouldActivate : !isCurrentlyActive;

	if (willActivate) {
		const targetSet = await db.query.emojiSets.findFirst({
			where: eq(emojiSets.id, emojiSetId)
		});
		if (!targetSet) {
			throw new Error("Collection d'emojis introuvable.");
		}
		const isOwner = targetSet.ownerId === userId && !targetSet.isDeletedByOwner;
		const isSaved = await db.query.userSavedEmojiSets.findFirst({
			where: and(
				eq(userSavedEmojiSets.userId, userId),
				eq(userSavedEmojiSets.emojiSetId, emojiSetId)
			)
		});
		if (!isOwner && !isSaved && (!targetSet.isPublished || targetSet.isDeletedByOwner)) {
			throw new Error("Vous n'avez pas accès à cette collection d'emojis.");
		}

		if (!currentActiveIds.includes(emojiSetId)) {
			currentActiveIds = [...currentActiveIds, emojiSetId];
		}
	} else {
		currentActiveIds = currentActiveIds.filter((id) => id !== emojiSetId);
	}

	await db
		.update(userTable)
		.set({
			activeEmojiSetIds: currentActiveIds,
			activeEmojiSetId: currentActiveIds[0] || null
		})
		.where(eq(userTable.id, userId));

	return {
		active: willActivate,
		activeEmojiSetIds: currentActiveIds
	};
}

/**
 * Définit une collection d'emojis comme active (ou vide toutes les collections actives si `null`).
 */
export async function setActiveEmojiSet(userId: string, emojiSetId: string | null) {
	if (emojiSetId === null) {
		await db
			.update(userTable)
			.set({ activeEmojiSetId: null, activeEmojiSetIds: [] })
			.where(eq(userTable.id, userId));
		return { activeEmojiSetId: null, activeEmojiSetIds: [] };
	}
	return await toggleActiveEmojiSet(userId, emojiSetId, true);
}

/**
 * Active ou désactive un pack d'emojis par défaut de l'instance pour un utilisateur donné.
 */
export async function toggleInstanceDefaultEmojiSetForUser(userId: string, emojiSetId: string) {
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { disabledEmojiSetIds: true }
	});
	if (!user) {
		throw new Error('Utilisateur non trouvé');
	}

	let disabled = (user.disabledEmojiSetIds as string[]) || [];
	const isDisabled = disabled.includes(emojiSetId);

	if (isDisabled) {
		disabled = disabled.filter((id) => id !== emojiSetId);
	} else {
		disabled = [...disabled, emojiSetId];
	}

	await db.update(userTable).set({ disabledEmojiSetIds: disabled }).where(eq(userTable.id, userId));

	return {
		disabledEmojiSetIds: disabled,
		isActive: !disabled.includes(emojiSetId)
	};
}

/**
 * Agrège les collections actives, les emojis disponibles et les favoris d'un utilisateur pour le client.
 */
export async function getUserActiveEmojiData(userId: string) {
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: {
			activeEmojiSetId: true,
			activeEmojiSetIds: true,
			disabledEmojiSetIds: true,
			favoriteEmojiIds: true
		}
	});

	if (!currentUser) {
		return {
			activeSets: [],
			emojis: [] as EmojiItem[],
			favoriteEmojis: [] as EmojiItem[]
		};
	}

	// 1. Sets par défaut de l'instance non désactivés par l'utilisateur
	const defaultSets = await getInstanceDefaultEmojiSets();
	const disabledIds = new Set((currentUser.disabledEmojiSetIds as string[]) || []);
	const activeDefaultSets = defaultSets.filter((s) => !disabledIds.has(s.id));

	// 2. Sets personnalisés activés par l'utilisateur
	let activeIds = (currentUser.activeEmojiSetIds as string[]) || [];
	if (activeIds.length === 0 && currentUser.activeEmojiSetId) {
		activeIds = [currentUser.activeEmojiSetId];
	}

	// Combiner les identifiants actifs sans doublons
	const allActiveIds = Array.from(new Set([...activeDefaultSets.map((s) => s.id), ...activeIds]));

	const sets =
		allActiveIds.length > 0
			? await db.query.emojiSets.findMany({
					where: inArray(emojiSets.id, allActiveIds)
				})
			: [];

	const allEmojis: EmojiItem[] = [];
	const seenEmojiIds = new Set<string>();

	for (const set of sets) {
		const list = (set.emojis as EmojiItem[]) || [];
		for (const em of list) {
			if (!seenEmojiIds.has(em.id)) {
				seenEmojiIds.add(em.id);
				allEmojis.push(em);
			}
		}
	}

	// Favoris personnels de l'utilisateur (doivent être disponibles même si leur collection d'origine est désactivée)
	const userFavIds = (currentUser.favoriteEmojiIds as string[]) || [];
	const favoriteEmojis: EmojiItem[] = [];

	if (userFavIds.length > 0) {
		const foundFavs = new Map<string, EmojiItem>();

		for (const em of allEmojis) {
			if (userFavIds.includes(em.id) && !foundFavs.has(em.id)) {
				foundFavs.set(em.id, em);
			}
		}

		const missingFromActive = userFavIds.filter((id) => !foundFavs.has(id));
		if (missingFromActive.length > 0) {
			for (const set of defaultSets) {
				for (const em of (set.emojis as EmojiItem[]) || []) {
					if (missingFromActive.includes(em.id) && !foundFavs.has(em.id)) {
						foundFavs.set(em.id, em);
					}
				}
			}

			const stillMissing = userFavIds.filter((id) => !foundFavs.has(id));
			if (stillMissing.length > 0) {
				const extraSets = await db.query.emojiSets.findMany({
					where: and(
						or(eq(emojiSets.ownerId, userId), eq(emojiSets.isPublished, true)),
						eq(emojiSets.isDeletedByOwner, false)
					)
				});
				for (const set of extraSets) {
					for (const em of (set.emojis as EmojiItem[]) || []) {
						if (stillMissing.includes(em.id) && !foundFavs.has(em.id)) {
							foundFavs.set(em.id, em);
						}
					}
				}
			}
		}

		for (const id of userFavIds) {
			const em = foundFavs.get(id);
			if (em) {
				favoriteEmojis.push(em);
				if (!seenEmojiIds.has(em.id)) {
					seenEmojiIds.add(em.id);
					allEmojis.push(em);
				}
			}
		}
	}

	return {
		activeSets: sets,
		emojis: allEmojis,
		favoriteEmojis
	};
}

/**
 * Indique si un utilisateur a sauvegardé une collection d'émojis donnée dans sa bibliothèque.
 */
export async function hasUserSavedEmojiSet(userId: string, emojiSetId: string): Promise<boolean> {
	const saved = await db.query.userSavedEmojiSets.findFirst({
		where: and(
			eq(userSavedEmojiSets.userId, userId),
			eq(userSavedEmojiSets.emojiSetId, emojiSetId)
		),
		columns: { emojiSetId: true }
	});
	return Boolean(saved);
}

type PublicEmojiCache = {
	byId: Record<string, { url: string; name: string }>;
	byName: Record<string, { url: string; name: string }>;
};

/**
 * Résout une liste de clés (id ou nom) d'émojis personnalisés vers leurs URLs et noms,
 * en interrogeant d'abord le cache public puis les packs privés/sauvegardés de l'utilisateur.
 */
export async function resolveCustomEmojis(
	requestedKeys: string[],
	userId?: string | null
): Promise<{ emojis: Record<string, string>; names: Record<string, string> }> {
	if (requestedKeys.length === 0) {
		return { emojis: {}, names: {} };
	}

	let publicIndex = getCached<PublicEmojiCache>('public_emoji_resolve_index');
	if (!publicIndex) {
		const publicSets = await db.query.emojiSets.findMany({
			where: or(eq(emojiSets.isPublished, true), eq(emojiSets.isInstanceDefault, true)),
			columns: { emojis: true }
		});

		const byId: Record<string, { url: string; name: string }> = {};
		const byName: Record<string, { url: string; name: string }> = {};

		for (const set of publicSets) {
			const list = (set.emojis as EmojiItem[]) || [];
			for (const em of list) {
				const cleanId = (em.id || '').toLowerCase();
				if (cleanId && !byId[cleanId]) {
					byId[cleanId] = { url: em.url, name: em.name };
				}
				const cleanName = (em.name || '').toLowerCase();
				if (cleanName && !byName[cleanName]) {
					byName[cleanName] = { url: em.url, name: em.name };
				}
			}
		}

		publicIndex = { byId, byName };
		setCached('public_emoji_resolve_index', publicIndex, 60_000);
	}

	const resultMap: Record<string, string> = {};
	const nameMap: Record<string, string> = {};
	const unresolvedKeys: string[] = [];

	for (const key of requestedKeys) {
		const match = publicIndex.byId[key] || publicIndex.byName[key];
		if (match) {
			resultMap[key] = match.url;
			nameMap[key] = match.name;
		} else {
			unresolvedKeys.push(key);
		}
	}

	if (unresolvedKeys.length > 0 && userId) {
		const savedRels = await db
			.select({ emojiSetId: userSavedEmojiSets.emojiSetId })
			.from(userSavedEmojiSets)
			.where(eq(userSavedEmojiSets.userId, userId));
		const savedIds = savedRels.map((r) => r.emojiSetId);

		const userSets = await db.query.emojiSets.findMany({
			where:
				savedIds.length > 0
					? or(eq(emojiSets.ownerId, userId), inArray(emojiSets.id, savedIds))
					: eq(emojiSets.ownerId, userId),
			columns: { emojis: true }
		});

		for (const set of userSets) {
			const list = (set.emojis as EmojiItem[]) || [];
			for (const em of list) {
				const cleanId = (em.id || '').toLowerCase();
				if (cleanId && unresolvedKeys.includes(cleanId) && !resultMap[cleanId]) {
					resultMap[cleanId] = em.url;
					nameMap[cleanId] = em.name;
				}
				const cleanName = (em.name || '').toLowerCase();
				if (cleanName && unresolvedKeys.includes(cleanName) && !resultMap[cleanName]) {
					resultMap[cleanName] = em.url;
					nameMap[cleanName] = em.name;
				}
			}
		}
	}

	return { emojis: resultMap, names: nameMap };
}
