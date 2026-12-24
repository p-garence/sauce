/**
 * @module server/chat/groups
 * @description Création et administration des conversations de groupe (membres, rôles admin, départ).
 */

import { db } from '#lib/server/db/index.ts';
import { chats, chatParticipants, user as userTable } from '#lib/server/db/schema/index.ts';
import { eq, and, inArray } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import {
	broadcastGroupChatSync,
	buildUserFederationHandle,
	isRemotelyHostedGroupChat,
	sendFederatedGroupAdminAction,
	sendFederatedGroupLeave
} from '#lib/server/federation/groupChat.ts';
import { getMessagePermission } from './conversations';

async function assertGroupAdmin(chatId: string, callerId: string): Promise<void> {
	const caller = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, callerId))
	});
	if (!caller?.isAdmin) throw error(403, 'Non autorisé');
}

/**
 * Crée un groupe avec des statuts d'invitation dynamiques.
 *
 * @param creatorId Identifiant du créateur
 * @param name Nom du groupe
 * @param usernames Noms d'utilisateurs invités
 * @param isEncrypted Indique si le groupe est chiffré de bout en bout
 * @returns Identifiant du nouveau chat groupe
 */
export async function createGroupChat(
	creatorId: string,
	name: string,
	usernames: string[],
	isEncrypted: boolean = false
): Promise<string> {
	const invitedUsers = await db
		.select({ id: userTable.id, username: userTable.username })
		.from(userTable)
		.where(inArray(userTable.username, usernames));

	if (invitedUsers.length === 0) throw error(400, 'Aucun utilisateur valide trouvé');

	const participantStatuses: { userId: string; status: 'accepted' | 'pending' }[] = [];
	for (const u of invitedUsers) {
		if (await isBlockedBidirectional(creatorId, u.id)) continue;
		const status = await getMessagePermission(creatorId, u.id);
		participantStatuses.push({ userId: u.id, status });
	}

	if (participantStatuses.length === 0) throw error(400, 'Aucun utilisateur valide trouvé');

	const chatId = await db.transaction(async (tx) => {
		const [newChat] = await tx
			.insert(chats)
			.values({ type: 'group', name: name.trim(), isEncrypted })
			.returning();

		const participants: {
			chatId: string;
			userId: string;
			isAdmin: boolean;
			status: 'accepted' | 'pending';
		}[] = [];
		for (const p of participantStatuses) {
			participants.push({ chatId: newChat.id, userId: p.userId, isAdmin: false, status: p.status });
		}

		participants.push({ chatId: newChat.id, userId: creatorId, isAdmin: true, status: 'accepted' });

		await tx.insert(chatParticipants).values(participants);

		return newChat.id;
	});

	void broadcastGroupChatSync(chatId).catch((err) =>
		console.warn('[Federation] Erreur broadcastGroupChatSync (create):', err)
	);

	return chatId;
}

/**
 * Met à jour les informations d'un groupe (nom, description, droits admin).
 */
export async function updateGroupInfo(
	chatId: string,
	userId: string,
	name: string,
	description: string | null,
	adminOnly: boolean
): Promise<void> {
	await assertGroupAdmin(chatId, userId);

	const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });

	await db
		.update(chats)
		.set({ name, description, adminOnlyMessaging: adminOnly })
		.where(eq(chats.id, chatId));

	if (chat && isRemotelyHostedGroupChat(chat)) {
		void sendFederatedGroupAdminAction({
			chatId,
			actorUserId: userId,
			action: { type: 'updateInfo', name, description, adminOnlyMessaging: adminOnly }
		}).catch((err) => console.warn('[Federation] Erreur updateInfo admin distant:', err));
	} else {
		void broadcastGroupChatSync(chatId).catch((err) =>
			console.warn('[Federation] Erreur broadcastGroupChatSync (updateInfo):', err)
		);
	}
}

/**
 * Ajoute un membre à un groupe.
 */
export async function addGroupMember(
	chatId: string,
	callerId: string,
	targetUsername: string,
	makeAdmin: boolean
): Promise<void> {
	await assertGroupAdmin(chatId, callerId);

	const userToAdd = await db.query.user.findFirst({
		where: eq(userTable.username, targetUsername)
	});
	if (!userToAdd) throw error(404, 'Utilisateur introuvable');

	const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });

	try {
		await db.insert(chatParticipants).values({
			chatId,
			userId: userToAdd.id,
			isAdmin: makeAdmin,
			status: 'pending'
		});
	} catch {
		throw error(400, 'Cet utilisateur est déjà dans le groupe');
	}

	if (chat && isRemotelyHostedGroupChat(chat)) {
		const targetHandle = buildUserFederationHandle(userToAdd);
		if (targetHandle) {
			void sendFederatedGroupAdminAction({
				chatId,
				actorUserId: callerId,
				action: { type: 'addMember', targetHandle, makeAdmin }
			}).catch((err) => console.warn('[Federation] Erreur addMember admin distant:', err));
		}
	} else {
		void broadcastGroupChatSync(chatId).catch((err) =>
			console.warn('[Federation] Erreur broadcastGroupChatSync (addMember):', err)
		);
	}
}

/**
 * Promeut ou rétrograde un administrateur de groupe.
 */
export async function toggleGroupAdmin(
	chatId: string,
	callerId: string,
	targetUserId: string,
	promote: boolean
): Promise<void> {
	await assertGroupAdmin(chatId, callerId);

	if (!promote && callerId === targetUserId) {
		const admins = await db.query.chatParticipants.findMany({
			where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.isAdmin, true))
		});
		if (admins.length <= 1) throw error(400, 'Vous êtes le dernier administrateur');
	}

	const [chat, targetUser] = await Promise.all([
		db.query.chats.findFirst({ where: eq(chats.id, chatId) }),
		db.query.user.findFirst({
			where: eq(userTable.id, targetUserId),
			columns: { username: true, isRemote: true, homeDomain: true }
		})
	]);

	await db
		.update(chatParticipants)
		.set({ isAdmin: promote })
		.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, targetUserId)));

	if (chat && isRemotelyHostedGroupChat(chat)) {
		const targetHandle = targetUser ? buildUserFederationHandle(targetUser) : null;
		if (targetHandle) {
			void sendFederatedGroupAdminAction({
				chatId,
				actorUserId: callerId,
				action: { type: 'toggleAdmin', targetHandle, promote }
			}).catch((err) => console.warn('[Federation] Erreur toggleAdmin admin distant:', err));
		}
	} else {
		void broadcastGroupChatSync(chatId).catch((err) =>
			console.warn('[Federation] Erreur broadcastGroupChatSync (toggleAdmin):', err)
		);
	}
}

/**
 * Retire un membre d'un groupe.
 */
export async function removeGroupMember(
	chatId: string,
	callerId: string,
	targetUserId: string
): Promise<void> {
	await assertGroupAdmin(chatId, callerId);
	if (callerId === targetUserId) throw error(400, 'Vous ne pouvez pas vous exclure vous-même');

	const [chat, targetUser] = await Promise.all([
		db.query.chats.findFirst({ where: eq(chats.id, chatId) }),
		db.query.user.findFirst({
			where: eq(userTable.id, targetUserId),
			columns: { username: true, isRemote: true, homeDomain: true }
		})
	]);

	await db
		.delete(chatParticipants)
		.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, targetUserId)));

	if (chat && isRemotelyHostedGroupChat(chat)) {
		const targetHandle = targetUser ? buildUserFederationHandle(targetUser) : null;
		if (targetHandle) {
			void sendFederatedGroupAdminAction({
				chatId,
				actorUserId: callerId,
				action: { type: 'removeMember', targetHandle }
			}).catch((err) => console.warn('[Federation] Erreur removeMember admin distant:', err));
		}
	} else {
		const extraDomains =
			targetUser?.isRemote && targetUser.homeDomain ? [targetUser.homeDomain] : [];
		void broadcastGroupChatSync(chatId, extraDomains).catch((err) =>
			console.warn('[Federation] Erreur broadcastGroupChatSync (removeMember):', err)
		);
	}
}

/**
 * Permet à un utilisateur de quitter un groupe.
 */
export async function leaveGroupChat(chatId: string, userId: string): Promise<void> {
	const caller = await db.query.chatParticipants.findFirst({
		where: and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, userId))
	});

	if (caller?.isAdmin) {
		const allParticipants = await db.query.chatParticipants.findMany({
			where: eq(chatParticipants.chatId, chatId)
		});
		const admins = allParticipants.filter((p) => p.isAdmin);

		if (admins.length === 1 && allParticipants.length > 1) {
			throw error(400, 'Vous êtes le dernier admin. Nommez un autre admin avant de quitter.');
		}
	}

	const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });

	if (chat && isRemotelyHostedGroupChat(chat)) {
		await sendFederatedGroupLeave({ chatId, userId }).catch((err) =>
			console.warn('[Federation] Erreur sendFederatedGroupLeave:', err)
		);
	}

	await db
		.delete(chatParticipants)
		.where(and(eq(chatParticipants.chatId, chatId), eq(chatParticipants.userId, userId)));

	if (chat && !isRemotelyHostedGroupChat(chat)) {
		void broadcastGroupChatSync(chatId).catch((err) =>
			console.warn('[Federation] Erreur broadcastGroupChatSync (leave):', err)
		);
	}
}
