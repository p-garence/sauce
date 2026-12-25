/**
 * @module server/federation/postDelivery
 * @description Point d'entrée de la livraison et réception fédérée des publications (`PostUpsert` / `PostDelete`).
 */

export { isEphemeralFederatedPostId, parseEphemeralFederatedPostId } from './helpers';
export {
	isFederatablePostVisibility,
	getDistinctRemoteFollowerDomains,
	getRemoteGroupRecipientsByDomain,
	getDistinctRemoteGroupMemberDomainsForOwner,
	getLocalPublicFederatedPostPayload,
	deliverPostUpsertToRemoteFollowers,
	deliverPostDeleteToRemoteFollowers
} from './postDeliveryOutbound';
export {
	materializeRemotePublicPost,
	resolveLocalOrFederatedPostId,
	registerFederationPostDeliveryHandlers
} from './postDeliveryInbound';
