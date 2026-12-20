/**
 * @module server/federation/registerHandlers
 * @description Enregistre en une seule passe (idempotente) l'ensemble des handlers entrants
 * de `/api/federation/inbox` (Follows, Posts, et prochainement Interactions & DM).
 */

import { registerFederationFollowHandlers } from './follows';
import { registerFederationPostDeliveryHandlers } from './postDelivery';
import { registerFederationLikeHandlers } from './likes';
import { registerFederationCommentHandlers } from './comments';
import { registerFederationDmHandlers } from './dm';
import { registerFederationAccountMoveHandlers } from './accountMove';
import { registerFederationStoryAndPackHandlers } from './storyDelivery';
import { registerFederationGroupChatHandlers } from './groupChat';

let initialized = false;

/**
 * Enregistre une seule fois tous les handlers entrants de l'inbox fédérée (idempotent).
 */
export function ensureFederationInboxHandlersRegistered(): void {
	if (initialized) return;
	initialized = true;
	registerFederationFollowHandlers();
	registerFederationPostDeliveryHandlers();
	registerFederationLikeHandlers();
	registerFederationCommentHandlers();
	registerFederationDmHandlers();
	registerFederationAccountMoveHandlers();
	registerFederationStoryAndPackHandlers();
	registerFederationGroupChatHandlers();
}
