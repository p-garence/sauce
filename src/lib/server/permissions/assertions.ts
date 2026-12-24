/**
 * @module server/permissions/assertions
 * @description Assertions d'accès HTTP (404/403/400) pour posts, stories, groupes et conversations.
 */

import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { posts, stories, userGroups, chatParticipants } from '#lib/server/db/schema/index.ts';
import { and, eq } from 'drizzle-orm';
import { isValidUuid } from '#lib/utils/validation.ts';
import { isBlockedBidirectional } from './blocks';
import { canSeePostSql, canSeeStorySql } from './visibility';

/**
 * Vérifie qu'un utilisateur a le droit de voir un post donné, sinon lève une erreur 404/403.
 */
export async function assertCanSeePost(viewerId: string | null | undefined, postId: string) {
	if (!isValidUuid(postId)) {
		throw error(404, 'Publication introuvable.');
	}

	const post = await db.query.posts.findFirst({
		where: and(eq(posts.id, postId), canSeePostSql(viewerId))
	});

	if (!post) {
		throw error(404, "Publication introuvable ou vous n'avez pas les droits pour la voir.");
	}

	return post;
}

/**
 * Vérifie qu'un utilisateur a le droit de voir/interagir avec une story, sinon lève une erreur 404/403.
 */
export async function assertCanSeeStory(
	viewerId: string | null | undefined,
	storyId: string,
	options?: { allowAuthorExpired?: boolean; ignoreExpiration?: boolean }
) {
	if (!isValidUuid(storyId)) {
		throw error(404, 'Story introuvable.');
	}

	const story = await db.query.stories.findFirst({
		where: and(eq(stories.id, storyId), canSeeStorySql(viewerId, options))
	});

	if (!story) {
		throw error(404, 'Story introuvable, expirée ou accès refusé.');
	}

	return story;
}

/**
 * Vérifie qu'un `groupId` existe et appartient bien à `userId`.
 */
export async function assertGroupOwner(
	userId: string,
	groupId: string | null | undefined
): Promise<string> {
	if (!isValidUuid(groupId)) {
		throw error(400, 'Identifiant de groupe invalide.');
	}

	const group = await db.query.userGroups.findFirst({
		where: and(eq(userGroups.id, groupId), eq(userGroups.ownerId, userId))
	});

	if (!group) {
		throw error(403, 'Ce groupe ne vous appartient pas ou est introuvable.');
	}

	return group.id;
}

/**
 * Vérifie que `userId` est participant autorisé du `chatId` et qu'aucun blocage n'empêche l'accès/l'envoi.
 */
export async function assertChatParticipant(
	userId: string,
	chatId: string,
	options?: { allowPendingOrRefusedRead?: boolean }
) {
	if (!isValidUuid(chatId)) {
		throw error(404, 'Conversation introuvable.');
	}

	const participation = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, userId)),
		with: {
			chat: {
				with: {
					participants: true
				}
			}
		}
	});

	if (!participation || !participation.chat) {
		throw error(403, 'Accès refusé : vous ne participez pas à cette conversation.');
	}

	if (!options?.allowPendingOrRefusedRead) {
		if (participation.status === 'blocked') {
			throw error(403, 'Cette discussion est bloquée.');
		}
		if (participation.status === 'refused') {
			throw error(403, 'Vous avez refusé cette discussion.');
		}
		if (participation.status === 'pending') {
			throw error(403, "Veuillez d'abord accepter l'invitation pour envoyer un message.");
		}
	}

	if (participation.chat.type === 'direct') {
		const other = participation.chat.participants.find((p) => p.userId !== userId);
		if (other && !options?.allowPendingOrRefusedRead) {
			if (other.status === 'blocked' || other.status === 'refused') {
				throw error(403, 'Impossible d’envoyer un message à cet utilisateur.');
			}
			const blocked = await isBlockedBidirectional(userId, other.userId);
			if (blocked) {
				throw error(403, 'Impossible d’envoyer un message : blocage actif.');
			}
		}
	}

	return participation;
}
