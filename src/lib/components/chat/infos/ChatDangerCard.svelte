<script lang="ts">
	/**
	 * @component ChatDangerCard
	 * @domain chat
	 * @description Zone des actions critiques d'une conversation (effacer la discussion, bloquer/débloquer en 1v1, ou quitter le groupe).
	 *
	 * @responsibilities
	 * - Proposer l'effacement de la conversation pour l'utilisateur courant (`?/clearChat`).
	 * - En 1v1 : proposer le blocage ou déblocage de l'interlocuteur (`?/toggleBlock`).
	 * - En groupe : proposer de quitter le groupe (`?/leaveGroup`) avec gestion des erreurs (ex: dernier admin).
	 */

	import { enhance } from '$app/forms';
	import {
		removeStoredChatKey,
		getDeleteChatConfirmMessage
	} from '#lib/client/utils/chatEncryption.ts';
	import { globalStream } from '#lib/client/stores/globalStreamState.svelte.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Identifiant de la conversation */
		chatId: string;
		/** Type de conversation */
		chatType: 'direct' | 'group';
		/** Indique si la conversation est chiffrée de bout en bout */
		isEncrypted?: boolean;
		/** En 1v1, indique si l'interlocuteur est actuellement bloqué par nous */
		amIBlocked?: boolean;
	}

	let { chatId, chatType, isEncrypted = false, amIBlocked = false }: Props = $props();

	let actionError = $state('');
</script>

<section class="danger-zone">
	{#if actionError}
		<div class="error-msg" style="margin-bottom: 12px;">{actionError}</div>
	{/if}

	<div class="danger-actions">
		<form
			method="POST"
			action="?/clearChat"
			{@attach enhance(() => {
				actionError = '';
				if (isEncrypted) {
					removeStoredChatKey(chatId);
				}
				globalStream.markChatAsRead(chatId);
				return async ({ result, update }) => {
					if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
						actionError = result.data?.error as string;
					}
					await update({ reset: false });
				};
			})}
		>
			<button
				type="submit"
				class="btn-danger-outline"
				onclick={(e) => {
					if (!confirm(getDeleteChatConfirmMessage(isEncrypted))) {
						e.preventDefault();
					}
				}}
			>
				{t('chat.infos.deleteConversation')}
			</button>
		</form>

		{#if chatType === 'direct'}
			<form
				method="POST"
				action="?/toggleBlock"
				{@attach enhance(() => {
					actionError = '';
					return async ({ result, update }) => {
						if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
							actionError = result.data?.error as string;
						}
						await update({ reset: false });
					};
				})}
			>
				<input type="hidden" name="action" value={amIBlocked ? 'unblock' : 'block'} />
				<button
					type="submit"
					class={amIBlocked ? 'btn-neutral' : 'btn-danger'}
					onclick={(e) => {
						if (
							!confirm(amIBlocked ? t('chat.infos.confirmUnblock') : t('chat.infos.confirmBlock'))
						) {
							e.preventDefault();
						}
					}}
				>
					{amIBlocked ? t('chat.infos.unblockUser') : t('chat.infos.blockUser')}
				</button>
			</form>
		{:else}
			<form
				method="POST"
				action="?/leaveGroup"
				{@attach enhance(() => {
					actionError = '';
					if (isEncrypted) {
						removeStoredChatKey(chatId);
					}
					globalStream.markChatAsRead(chatId);
					return async ({ result, update }) => {
						if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
							actionError = result.data?.error as string;
						}
						await update({ reset: false });
					};
				})}
			>
				<button
					type="submit"
					class="btn-danger"
					onclick={(e) => {
						if (!confirm(t('chat.infos.confirmLeaveGroup'))) {
							e.preventDefault();
						}
					}}
				>
					{t('chat.infos.leaveGroup')}
				</button>
			</form>
		{/if}
	</div>
</section>

<style>
	.danger-zone {
		margin-top: auto;
		padding-top: 24px;
		border-top: 1px solid var(--danger-soft);
		width: 100%;
		box-sizing: border-box;
	}

	.danger-actions {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.btn-danger,
	.btn-danger-outline,
	.btn-neutral {
		width: 100%;
		padding: 13px;
		font-weight: 700;
		font-size: 0.96rem;
		border-radius: var(--radius-md);
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-danger {
		background: var(--bg-surface);
		color: var(--danger);
		border: 2px solid var(--danger);
	}

	.btn-danger:hover {
		background: var(--danger);
		color: var(--text-on-accent);
	}

	.btn-danger-outline {
		background: var(--danger-soft);
		color: var(--danger-text);
		border: 1px solid var(--danger-border);
	}

	.btn-danger-outline:hover {
		background: var(--danger-border);
	}

	.btn-neutral {
		background: var(--bg-subtle);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
	}

	.btn-neutral:hover {
		background: var(--bg-hover);
	}

	.error-msg {
		color: var(--danger);
		font-size: 0.9rem;
		font-weight: 600;
		text-align: center;
	}
</style>
