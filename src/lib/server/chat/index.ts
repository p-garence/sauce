/**
 * @module server/chat
 * @description Point d'entrée du domaine chat ré-exportant les fonctionnalités de conversations et messages.
 */

export {
	getMessagePermission,
	getOrCreateDirectChat,
	getOrCreateDirectChatWithDetails,
	getPairedDirectChatId,
	softDeleteChat,
	acceptChatInvitation,
	rejectChatInvitation,
	blockChatUser,
	unblockChatUser,
	toggleChatMute,
	assertCanSendChatMessage
} from './conversations';

export {
	createGroupChat,
	updateGroupInfo,
	addGroupMember,
	toggleGroupAdmin,
	removeGroupMember,
	leaveGroupChat
} from './groups';

export { sendChatMessage, updateChatMessage, deleteChatMessage } from './messages';

export { formatMessageReactions, toggleMessageReaction } from './reactions';

export {
	getChatMessageHistory,
	markChatAsRead,
	getUnreadAndMutedChats,
	getUserChatList,
	getChatPageData,
	getChatInfosData
} from './queries';
