import { error, redirect, isHttpError } from '@sveltejs/kit';
import { requireSession } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { chats } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import {
	updateGroupInfo,
	addGroupMember,
	toggleGroupAdmin,
	removeGroupMember,
	leaveGroupChat,
	toggleChatMute,
	softDeleteChat,
	blockChatUser,
	unblockChatUser
} from '$lib/server/chat';
import { isValidUuid } from '$lib/utils/validation';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { sessionUser } = await parent();
	const chatId = params.chatId;

	if (!isValidUuid(chatId)) {
		throw error(404, 'Conversation introuvable');
	}

	const chatInfo = await db.query.chats.findFirst({
		where: eq(chats.id, chatId),
		with: {
			participants: {
				with: {
					user: {
						columns: {
							id: true,
							name: true,
							username: true,
							image: true,
							bio: true,
							profileVisibility: true
						}
					}
				}
			}
		}
	});

	if (!chatInfo) throw error(404, 'Conversation introuvable');

	const currentParticipant = chatInfo.participants.find((p) => p.userId === sessionUser.id);
	if (!currentParticipant) throw error(403, 'Accès refusé');

	const adminsCount = chatInfo.participants.filter((p) => p.isAdmin).length;
	const isEncrypted = Boolean(chatInfo.isEncrypted);

	let otherUser: {
		id: string;
		name: string | null;
		username: string;
		image: string | null;
		bio: string | null;
	} | null = null;

	if (chatInfo.type === 'direct') {
		const otherParticipant = chatInfo.participants.find((p) => p.userId !== sessionUser.id);
		if (otherParticipant?.user) {
			const u = otherParticipant.user;
			const canSeeBio = u.profileVisibility?.bio !== false;
			otherUser = {
				id: u.id,
				name: u.name,
				username: u.username || '',
				image: u.image,
				bio: canSeeBio ? u.bio : null
			};
		}
	}

	const amIBlocked =
		currentParticipant.status === 'blocked' || currentParticipant.status === 'refused';

	return {
		chat: {
			...chatInfo,
			isEncrypted
		},
		participants: chatInfo.participants,
		otherUser,
		amIBlocked,
		isAdmin: currentParticipant.isAdmin,
		isOnlyAdmin: currentParticipant.isAdmin && adminsCount === 1,
		isMuted: currentParticipant.isMuted,
		currentUserId: sessionUser.id
	};
};

function handleError(err: unknown) {
	if (isHttpError(err)) return { error: err.body.message };
	return { error: 'Une erreur est survenue' };
}

export const actions: Actions = {
	updateGroup: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const name = data.get('name')?.toString();
		const description = data.get('description')?.toString();
		const adminOnly = data.get('adminOnlyMessaging') === 'true';

		if (!name || name.trim() === '') return { error: 'Le nom est requis' };

		try {
			await updateGroupInfo(
				params.chatId,
				session.user.id,
				name.trim(),
				description?.trim() || null,
				adminOnly
			);
			return { success: true };
		} catch (err) {
			return handleError(err);
		}
	},

	addMember: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const username = data.get('username')?.toString();
		const makeAdmin = data.get('makeAdmin') === 'true';

		if (!username) return { error: "Nom d'utilisateur requis" };

		try {
			await addGroupMember(params.chatId, session.user.id, username, makeAdmin);
			return { success: true };
		} catch (err) {
			return handleError(err);
		}
	},

	toggleAdmin: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const targetUserId = data.get('userId')?.toString();
		const action = data.get('action')?.toString();

		if (!targetUserId || !action) return { error: 'Données manquantes' };

		try {
			await toggleGroupAdmin(params.chatId, session.user.id, targetUserId, action === 'promote');
			return { success: true };
		} catch (err) {
			return handleError(err);
		}
	},

	removeMember: async ({ request, params }) => {
		const session = await requireSession(request);
		const targetUserId = (await request.formData()).get('userId')?.toString();

		if (!targetUserId) return { error: 'ID requis' };

		try {
			await removeGroupMember(params.chatId, session.user.id, targetUserId);
			return { success: true };
		} catch (err) {
			return handleError(err);
		}
	},

	leaveGroup: async ({ request, params }) => {
		const session = await requireSession(request);
		try {
			await leaveGroupChat(params.chatId, session.user.id);
		} catch (err) {
			return handleError(err);
		}
		throw redirect(303, '/chat');
	},

	toggleMute: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const muteStr = data.get('mute')?.toString();
		const mute = muteStr !== undefined ? muteStr === 'true' : undefined;
		try {
			const isMuted = await toggleChatMute(params.chatId, session.user.id, mute);
			return { success: true, isMuted };
		} catch (err) {
			return handleError(err);
		}
	},

	clearChat: async ({ request, params }) => {
		const session = await requireSession(request);
		try {
			await softDeleteChat(params.chatId, session.user.id);
		} catch (err) {
			return handleError(err);
		}
		throw redirect(303, '/chat');
	},

	toggleBlock: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const action = data.get('action')?.toString();
		try {
			if (action === 'unblock') {
				await unblockChatUser(params.chatId, session.user.id);
			} else {
				await blockChatUser(params.chatId, session.user.id);
			}
			return { success: true };
		} catch (err) {
			return handleError(err);
		}
	}
};
