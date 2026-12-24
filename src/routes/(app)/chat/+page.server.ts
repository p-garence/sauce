import { redirect } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import type { PageServerLoad, Actions } from './$types';
import {
	getUserChatList,
	softDeleteChat,
	acceptChatInvitation,
	rejectChatInvitation,
	toggleChatMute
} from '#lib/server/chat/index.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');
	const currentUserId = sessionUser.id;

	const contacts = await getUserChatList(currentUserId);

	return { contacts, currentUserId };
};
export const actions: Actions = {
	acceptChat: async ({ request }) => {
		const session = await requireSession(request);
		const chatId = (await request.formData()).get('chatId')?.toString();
		if (chatId) await acceptChatInvitation(chatId, session.user.id);
		return { success: true };
	},

	rejectChat: async ({ request }) => {
		const session = await requireSession(request);
		const chatId = (await request.formData()).get('chatId')?.toString();
		if (chatId) await rejectChatInvitation(chatId, session.user.id);
		return { success: true };
	},

	clearChat: async ({ request, url }) => {
		const session = await requireSession(request);
		const formData = await request.formData().catch(() => null);
		const chatId = formData?.get('chatId')?.toString() || url.searchParams.get('chatId');
		if (chatId) await softDeleteChat(chatId, session.user.id);
		return { success: true };
	},

	toggleMuteChat: async ({ request }) => {
		const session = await requireSession(request);
		const data = await request.formData();
		const chatId = data.get('chatId')?.toString();
		const muteStr = data.get('mute')?.toString();
		const mute = muteStr !== undefined ? muteStr === 'true' : undefined;
		if (chatId) {
			const isMuted = await toggleChatMute(chatId, session.user.id, mute);
			return { success: true, isMuted };
		}
		return { success: false };
	}
};
