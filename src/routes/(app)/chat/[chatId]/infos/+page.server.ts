import { error, redirect, isHttpError } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import {
	getChatInfosData,
	updateGroupInfo,
	addGroupMember,
	toggleGroupAdmin,
	removeGroupMember,
	leaveGroupChat,
	toggleChatMute,
	softDeleteChat,
	blockChatUser,
	unblockChatUser
} from '#lib/server/chat/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');
	const chatId = params.chatId;

	if (!isValidUuid(chatId)) {
		throw error(404, 'Conversation introuvable');
	}

	return getChatInfosData(chatId, sessionUser.id);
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
