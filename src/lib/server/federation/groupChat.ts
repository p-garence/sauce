/**
 * @module server/federation/groupChat
 * @description Point d'entrée de la messagerie de groupe inter-instances.
 */

export {
	type GroupChatAdminActionPayload,
	isRemotelyHostedGroupChat,
	buildUserFederationHandle,
	broadcastGroupChatSync,
	sendFederatedGroupMessage,
	sendFederatedGroupMessageUpdate,
	sendFederatedGroupMessageDelete,
	sendFederatedGroupLeave,
	sendFederatedGroupAdminAction
} from './groupChatOutbound';
export { registerFederationGroupChatHandlers } from './groupChatInbound';
