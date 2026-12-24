/**
 * @module server/emojiPreferences
 * @description Gestion des 6 émojis favoris rapides d'un utilisateur et résolution des shortcodes :emoji: depuis `asset_packs`.
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks, user, userAssetPacks } from '#lib/server/db/schema/index.ts';
import { and, eq, or } from 'drizzle-orm';
import type { EmojiPackPayload } from '#lib/assets/types.ts';

const MAX_FAVORITE_EMOJIS = 6;

/**
 * Remplace la liste complète des émojis favoris d'un utilisateur (max 6).
 */
export async function setUserFavoriteEmojis(userId: string, favoriteEmojiIds: string[]) {
	const cleaned = Array.from(
		new Set(
			favoriteEmojiIds
				.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
				.map((id) => id.trim())
		)
	).slice(0, MAX_FAVORITE_EMOJIS);

	await db.update(user).set({ favoriteEmojiIds: cleaned }).where(eq(user.id, userId));
	return { favoriteEmojiIds: cleaned };
}

/**
 * Ajoute, remplace ou bascule un émoji favori de l'utilisateur (max 6).
 */
export async function toggleUserFavoriteEmoji(
	userId: string,
	emojiId: string,
	replaceEmojiId?: string
) {
	const cleanId = emojiId.trim();
	const current = await db.query.user.findFirst({
		where: eq(user.id, userId),
		columns: { favoriteEmojiIds: true }
	});

	let list = Array.isArray(current?.favoriteEmojiIds)
		? [...(current.favoriteEmojiIds as string[])]
		: [];

	if (replaceEmojiId) {
		const idx = list.indexOf(replaceEmojiId);
		if (idx !== -1) {
			list = list.filter((id) => id !== cleanId);
			const nextIdx = Math.min(idx, list.length);
			list.splice(nextIdx, 1, cleanId);
		} else {
			list = list.filter((id) => id !== cleanId);
			list.push(cleanId);
		}
	} else if (list.includes(cleanId)) {
		list = list.filter((id) => id !== cleanId);
	} else {
		list.push(cleanId);
	}

	const next = Array.from(new Set(list)).slice(0, MAX_FAVORITE_EMOJIS);
	await db.update(user).set({ favoriteEmojiIds: next }).where(eq(user.id, userId));
	return { favoriteEmojiIds: next };
}

/**
 * Retire un émoji des favoris rapides de l'utilisateur.
 */
export async function removeUserFavoriteEmoji(userId: string, emojiId: string) {
	const cleanId = emojiId.trim();
	const current = await db.query.user.findFirst({
		where: eq(user.id, userId),
		columns: { favoriteEmojiIds: true }
	});
	const list = Array.isArray(current?.favoriteEmojiIds)
		? (current.favoriteEmojiIds as string[])
		: [];
	const next = list.filter((id) => id !== cleanId);
	await db.update(user).set({ favoriteEmojiIds: next }).where(eq(user.id, userId));
	return { favoriteEmojiIds: next };
}

/**
 * Résout une liste de clés d'émojis (id ou nom) en URLs d'images accessibles au viewer.
 */
export async function resolveCustomEmojis(
	requestedKeys: string[],
	viewerId: string | null
): Promise<{ emojis: Record<string, string>; names: Record<string, string> }> {
	if (requestedKeys.length === 0) {
		return { emojis: {}, names: {} };
	}

	const keySet = new Set(requestedKeys.map((k) => k.toLowerCase()));
	const emojis: Record<string, string> = {};
	const names: Record<string, string> = {};

	const publicOrDefaultPacks = await db.query.assetPacks.findMany({
		where: and(
			eq(assetPacks.kind, 'emoji'),
			or(
				eq(assetPacks.isPublished, true),
				eq(assetPacks.isInstanceDefault, true),
				...(viewerId ? [eq(assetPacks.ownerId, viewerId)] : [])
			)
		),
		columns: { id: true, payload: true }
	});

	const candidatePayloads: EmojiPackPayload[] = publicOrDefaultPacks.map(
		(p) => p.payload as EmojiPackPayload
	);

	if (viewerId) {
		const savedRows = await db.query.userAssetPacks.findMany({
			where: eq(userAssetPacks.userId, viewerId),
			with: { pack: { columns: { kind: true, payload: true } } }
		});
		for (const row of savedRows) {
			if (row.pack?.kind === 'emoji') {
				candidatePayloads.push(row.pack.payload as EmojiPackPayload);
			}
		}
	}

	for (const payload of candidatePayloads) {
		const list = Array.isArray(payload?.emojis) ? payload.emojis : [];
		for (const em of list) {
			if (!em?.url) continue;
			const idKey = em.id?.toLowerCase();
			const nameKey = em.name?.toLowerCase();
			if (idKey && keySet.has(idKey) && !emojis[idKey]) {
				emojis[idKey] = em.url;
				if (em.name) names[idKey] = em.name;
			}
			if (nameKey && keySet.has(nameKey) && !emojis[nameKey]) {
				emojis[nameKey] = em.url;
				names[nameKey] = em.name;
			}
		}
	}

	return { emojis, names };
}
