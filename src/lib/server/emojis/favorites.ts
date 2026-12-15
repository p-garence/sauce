/**
 * @module server/emojis/favorites
 * @description Gestion des emojis favoris rapides (barre de 6 favoris) par utilisateur.
 */

import { db } from '$lib/server/db';
import { user as userTable } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

/**
 * Remplace la liste des emojis favoris rapides d'un utilisateur (maximum 6).
 */
export async function setUserFavoriteEmojis(userId: string, favoriteEmojiIds: string[]) {
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { favoriteEmojiIds: true }
	});
	if (!user) {
		throw new Error('Utilisateur non trouvé');
	}

	const cleaned = Array.from(
		new Set(favoriteEmojiIds.filter((id): id is string => typeof id === 'string'))
	).slice(0, 6);

	await db.update(userTable).set({ favoriteEmojiIds: cleaned }).where(eq(userTable.id, userId));

	return {
		favoriteEmojiIds: cleaned
	};
}

/**
 * Retire un emoji de la barre de favoris rapides d'un utilisateur.
 */
export async function removeUserFavoriteEmoji(userId: string, emojiId: string) {
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { favoriteEmojiIds: true }
	});
	if (!user) {
		throw new Error('Utilisateur non trouvé');
	}

	const favs = ((user.favoriteEmojiIds as string[]) || []).filter((id) => id !== emojiId);
	await db.update(userTable).set({ favoriteEmojiIds: favs }).where(eq(userTable.id, userId));

	return {
		favoriteEmojiIds: favs
	};
}

/**
 * Ajoute, retire ou remplace un emoji dans la barre de favoris rapides (limite de 6).
 */
export async function toggleUserFavoriteEmoji(
	userId: string,
	emojiId: string,
	replaceEmojiId?: string
) {
	const user = await db.query.user.findFirst({
		where: eq(userTable.id, userId),
		columns: { favoriteEmojiIds: true }
	});
	if (!user) {
		throw new Error('Utilisateur non trouvé');
	}

	let favs = (user.favoriteEmojiIds as string[]) || [];

	if (replaceEmojiId) {
		const idx = favs.indexOf(replaceEmojiId);
		if (idx !== -1) {
			favs[idx] = emojiId;
			favs = favs.filter((id, i) => i === idx || id !== emojiId);
		} else {
			if (favs.length < 6 && !favs.includes(emojiId)) {
				favs.push(emojiId);
			}
		}
	} else {
		const isFav = favs.includes(emojiId);
		if (isFav) {
			favs = favs.filter((id) => id !== emojiId);
		} else {
			if (favs.length >= 6) {
				throw new Error('La barre de favoris rapide est limitée à 6 emojis.');
			}
			favs = [...favs, emojiId];
		}
	}

	favs = Array.from(new Set(favs)).slice(0, 6);

	await db.update(userTable).set({ favoriteEmojiIds: favs }).where(eq(userTable.id, userId));

	return {
		favoriteEmojiIds: favs,
		isFavorite: favs.includes(emojiId)
	};
}
