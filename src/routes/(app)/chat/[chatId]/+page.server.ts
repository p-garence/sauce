import { error, redirect, isHttpError } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import type { PageServerLoad, Actions } from './$types';
import {
	getChatPageData,
	softDeleteChat,
	sendChatMessage,
	blockChatUser,
	acceptChatInvitation,
	rejectChatInvitation,
	unblockChatUser,
	toggleChatMute,
	deleteChatMessage,
	updateChatMessage,
	assertCanSendChatMessage
} from '#lib/server/chat/index.ts';
import { saveChatFile, getUserMediaUsage, formatBytes } from '#lib/server/media/index.ts';
import { isValidUuid } from '#lib/utils/validation.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	if (!isValidUuid(params.chatId)) {
		throw error(404, 'Conversation introuvable');
	}

	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	const settings = await getInstanceSettings();

	return getChatPageData({
		chatId: params.chatId,
		currentUserId: sessionUser.id,
		currentUsername: sessionUser.username,
		perChat: settings.performanceSettings.messagesPerChat
	});
};

export const actions: Actions = {
	sendMessage: async ({ request, params }) => {
		const session = await requireSession(request);
		const formData = await request.formData();
		const content = formData.get('content')?.toString() || '';
		const file = formData.get('file') as File | null;

		const hasText = content.trim().length > 0;
		const hasFile = file instanceof File && file.size > 0;

		if (!hasText && !hasFile) return { success: false, error: 'Message vide' };

		try {
			const { chatInfo } = await assertCanSendChatMessage(session.user.id, params.chatId);

			if (chatInfo.isEncrypted && hasFile) {
				return {
					success: false,
					error: 'Les pièces jointes ne sont pas autorisées dans une discussion chiffrée.'
				};
			}

			let savedMedia = null;
			if (hasFile && file) {
				// Vérifier le quota de l'utilisateur
				const userUsage = await getUserMediaUsage(session.user.id);
				if (userUsage.totalBytes + file.size > userUsage.quotaBytes) {
					return {
						success: false,
						error: `Quota de stockage dépassé (${formatBytes(userUsage.totalBytes)} / ${formatBytes(userUsage.quotaBytes)}). Supprimez d'anciens médias pour libérer de l'espace.`
					};
				}

				const saved = await saveChatFile(file);
				savedMedia = {
					url: saved.content,
					type: saved.type,
					name: saved.name,
					size: saved.size
				};
			}

			const newMessage = await sendChatMessage(
				params.chatId,
				session.user.id,
				content.trim(),
				savedMedia
			);
			return { success: true, newMessage };
		} catch (err) {
			if (isHttpError(err)) return { success: false, error: err.body.message };
			return { success: false, error: "Erreur lors de l'envoi" };
		}
	},

	acceptChat: async ({ request, params }) => {
		const session = await requireSession(request);
		await acceptChatInvitation(params.chatId, session.user.id);
		return { success: true };
	},
	rejectChat: async ({ request, params }) => {
		const session = await requireSession(request);
		await rejectChatInvitation(params.chatId, session.user.id);
		return { success: true };
	},
	blockChat: async ({ request, params }) => {
		const session = await requireSession(request);
		await blockChatUser(params.chatId, session.user.id);
		return { success: true };
	},
	unblockChat: async ({ request, params }) => {
		const session = await requireSession(request);
		await unblockChatUser(params.chatId, session.user.id);
		return { success: true };
	},
	clearChat: async ({ request, params }) => {
		const session = await requireSession(request);
		await softDeleteChat(params.chatId, session.user.id);
		return { success: true };
	},
	toggleMute: async ({ request, params }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const muteStr = data.get('mute')?.toString();
		const mute = muteStr !== undefined ? muteStr === 'true' : undefined;
		const isMuted = await toggleChatMute(params.chatId, session.user.id, mute);
		return { success: true, isMuted };
	},
	deleteMessage: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const messageId = data.get('messageId')?.toString();
		if (!messageId) return { success: false, error: 'ID de message manquant' };
		try {
			await deleteChatMessage(messageId, session.user.id);
			return { success: true };
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Erreur lors de la suppression';
			return { success: false, error: message };
		}
	},
	editMessage: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const messageId = data.get('messageId')?.toString();
		const content = data.get('content')?.toString() || '';
		if (!messageId) return { success: false, error: 'ID de message manquant' };
		try {
			const updated = await updateChatMessage(messageId, session.user.id, content);
			return { success: true, message: updated };
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Erreur lors de la modification';
			return { success: false, error: message };
		}
	}
};
