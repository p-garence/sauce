/**
 * @module server/federation/accountMove
 * @description Point d'entrée du protocole fédéré de migration de compte (`AccountMoved`).
 */

export type { AccountMovePreview } from '#lib/types/index.ts';
export {
	type MoveTargetTokenPayload,
	signMoveTargetToken,
	verifyMoveTargetToken,
	peekMoveTargetTokenPayload,
	createMoveTargetTokenForUser
} from './accountMoveTokens';
export {
	previewAccountMove,
	verifyLocalAccountPassword,
	executeAccountMove,
	cancelAccountMove,
	getMemberInstanceOverview
} from './accountMoveExecution';
export { registerFederationAccountMoveHandlers } from './accountMoveInbound';
