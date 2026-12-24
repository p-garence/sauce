/**
 * @module server/mentions
 * @description Détection, vérification des permissions, suggestions et notifications de mentions @pseudo.
 */

import { db } from '#lib/server/db/index.ts';
import {
	user as userTable,
	posts,
	chatParticipants,
	follows
} from '#lib/server/db/schema/index.ts';
import { and, eq, ilike, inArray, not, or, sql } from 'drizzle-orm';
import { sendNotification } from '#lib/server/notifications.ts';
import {
	assertChatParticipant,
	isBlockedBidirectional,
	canSeePostSql,
	notBlockedSql
} from '#lib/server/permissions/index.ts';

/**
 * Extrait les mentions uniques (@username) d'un texte.
 * Supporte les lettres, chiffres, underscores et points.
 */
export function extractMentions(text: string | null | undefined): string[] {
	if (!text) return [];
	const matches = text.match(/(?:^|\s)@([a-zA-Z0-9_.]{3,30})/g);
	if (!matches) return [];

	const usernames = matches.map((m) => m.trim().replace(/^@/, '').toLowerCase());
	return Array.from(new Set(usernames));
}

/**
 * Récupère les IDs et informations des utilisateurs mentionnés existants en base.
 */
export async function getMentionedUsers(usernames: string[]) {
	if (usernames.length === 0) return [];

	const lowerUsernames = usernames.map((u) => u.toLowerCase());

	return db.query.user.findMany({
		where: inArray(sql`LOWER(${userTable.username})`, lowerUsernames),
		columns: {
			id: true,
			username: true,
			name: true,
			image: true,
			profileVisibility: true
		}
	});
}

/**
 * Envoie une notification à chaque personne mentionnée dans un texte.
 * - Évite l'auto-notification (l'auteur ne se notifie pas lui-même).
 * - Dédoublonne les mentions.
 * - Peut restreindre à une liste d'utilisateurs autorisés (ex: membres du chat).
 * - Ne notifie pas les utilisateurs qui ont désactivé les mentions ou avec qui un blocage existe.
 * - Ne notifie pas les utilisateurs qui n'ont pas accès à la publication concernée.
 */
export async function notifyMentions(params: {
	actorId: string;
	text: string | null | undefined;
	entityId: string;
	context: 'post' | 'comment' | 'chat';
	allowedRecipientIds?: string[];
}) {
	const { actorId, text, entityId, context, allowedRecipientIds } = params;
	const usernames = extractMentions(text);
	if (usernames.length === 0) return [];

	const mentionedUsers = await getMentionedUsers(usernames);
	const notifiedUserIds: string[] = [];

	for (const target of mentionedUsers) {
		// Pas d'auto-notification
		if (target.id === actorId) continue;

		// Si l'utilisateur n'autorise pas les mentions, pas de notification
		const allowsMentions = target.profileVisibility?.allowMentions ?? true;
		if (!allowsMentions) continue;

		// Si une liste blanche d'utilisateurs est fournie (ex: membres du chat ou du groupe), vérifier la présence
		if (allowedRecipientIds && !allowedRecipientIds.includes(target.id)) continue;

		// Vérifier les blocages et la visibilité du post si db.select est disponible
		if (typeof db.select === 'function') {
			if (await isBlockedBidirectional(actorId, target.id)) continue;

			if (context === 'post' || context === 'comment') {
				const [visiblePost] = await db
					.select({ id: posts.id })
					.from(posts)
					.where(and(eq(posts.id, entityId), canSeePostSql(target.id)))
					.limit(1);
				if (!visiblePost) continue;
			}
		}

		let contextLabel = 'une publication';
		if (context === 'comment') contextLabel = 'un commentaire';
		if (context === 'chat') contextLabel = 'un message';

		await sendNotification({
			recipientId: target.id,
			actorId,
			type: 'mention',
			entityId,
			content: contextLabel
		});

		notifiedUserIds.push(target.id);
	}

	return notifiedUserIds;
}

export interface MentionSuggestion {
	id: string;
	username: string;
	name: string | null;
	image: string | null;
	isChatMember?: boolean;
}

/**
 * Retourne des suggestions d'utilisateurs mentionnables (membres du chat en priorité,
 * puis personnes suivies, puis recherche globale hors comptes bannis et profils distants privés).
 */
export async function getMentionSuggestions(
	currentUserId: string,
	q: string,
	chatId?: string | null
): Promise<MentionSuggestion[]> {
	const results: MentionSuggestion[] = [];
	const seenIds = new Set<string>();

	const allowMentionsCondition = sql`(${userTable.profileVisibility}->>'allowMentions' IS NULL OR ${userTable.profileVisibility}->>'allowMentions' != 'false')`;
	const notBanned = eq(userTable.isBanned, false);
	const notBlocked = notBlockedSql(currentUserId, userTable.id);

	// 1. Membres du chat en priorité
	if (chatId) {
		await assertChatParticipant(currentUserId, chatId, { allowPendingOrRefusedRead: true });

		const members = await db
			.select({
				id: userTable.id,
				username: userTable.username,
				name: userTable.name,
				image: userTable.image
			})
			.from(chatParticipants)
			.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
			.where(
				and(
					eq(chatParticipants.chatId, chatId),
					not(eq(chatParticipants.userId, currentUserId)),
					notBanned,
					allowMentionsCondition,
					notBlocked,
					q ? or(ilike(userTable.username, `${q}%`), ilike(userTable.name, `%${q}%`)) : undefined
				)
			)
			.limit(6);

		for (const m of members) {
			if (m.username && !seenIds.has(m.id)) {
				seenIds.add(m.id);
				results.push({ ...m, username: m.username, isChatMember: true });
			}
		}
	}

	// 2. Personnes suivies
	if (results.length < 8) {
		const followed = await db
			.select({
				id: userTable.id,
				username: userTable.username,
				name: userTable.name,
				image: userTable.image
			})
			.from(follows)
			.innerJoin(userTable, eq(follows.followingId, userTable.id))
			.where(
				and(
					eq(follows.followerId, currentUserId),
					eq(follows.status, 'accepted'),
					notBanned,
					allowMentionsCondition,
					notBlocked,
					q ? or(ilike(userTable.username, `${q}%`), ilike(userTable.name, `%${q}%`)) : undefined
				)
			)
			.limit(8 - results.length);

		for (const u of followed) {
			if (u.username && !seenIds.has(u.id)) {
				seenIds.add(u.id);
				results.push({ ...u, username: u.username });
			}
		}
	}

	// 3. Recherche globale (hors bannis et profils distants privés)
	if (results.length < 8) {
		const others = await db
			.select({
				id: userTable.id,
				username: userTable.username,
				name: userTable.name,
				image: userTable.image
			})
			.from(userTable)
			.where(
				and(
					not(eq(userTable.id, currentUserId)),
					notBanned,
					sql`(${userTable.isRemote} = false OR COALESCE((${userTable.profileVisibility}->>'isPublicProfile')::boolean, true) = true)`,
					allowMentionsCondition,
					notBlocked,
					q ? or(ilike(userTable.username, `${q}%`), ilike(userTable.name, `%${q}%`)) : undefined
				)
			)
			.limit(8 - results.length);

		for (const u of others) {
			if (u.username && !seenIds.has(u.id)) {
				seenIds.add(u.id);
				results.push({ ...u, username: u.username });
			}
		}
	}

	return results;
}

/**
 * Indique pour une liste de pseudos s'ils existent et autorisent les mentions `@`.
 */
export async function getMentionStatuses(usernames: string[]): Promise<Record<string, boolean>> {
	if (usernames.length === 0) return {};

	const foundUsers = await db.query.user.findMany({
		where: inArray(sql`LOWER(${userTable.username})`, usernames),
		columns: {
			username: true,
			profileVisibility: true
		}
	});

	const statuses: Record<string, boolean> = {};
	for (const uname of usernames) {
		statuses[uname] = false;
	}

	for (const u of foundUsers) {
		if (u.username) {
			const lower = u.username.toLowerCase();
			statuses[lower] = u.profileVisibility?.allowMentions ?? true;
		}
	}

	return statuses;
}
