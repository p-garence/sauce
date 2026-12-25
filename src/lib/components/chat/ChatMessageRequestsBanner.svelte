<script lang="ts">
	/**
	 * @component ChatMessageRequestsBanner
	 * @domain chat
	 * @description Bandeaux de statut des demandes de messages (en attente, approbation requise, refusé, bloqué, lecture seule).
	 *
	 * @responsibilities
	 * - Informer l'utilisateur sur l'état de la relation (bloqué, refusé, salon restreint).
	 * - Permettre l'envoi d'un message initial d'introduction lorsque la demande est initiée.
	 * - Proposer les actions d'acceptation ou de refus d'une invitation reçue.
	 */

	import { enhance } from '$app/forms';
	import { encryptChatMessage } from '#lib/client/utils/chatEncryption.ts';
	import type { Message } from '#lib/types/index.ts';

	type ChatMessage = Message & {
		sender?: { name: string | null; username: string | null; image: string | null } | null;
	};

	interface Props {
		/** Nom ou titre de l'interlocuteur */
		title: string;
		/** Indique si la discussion est chiffrée de bout en bout */
		isEncrypted?: boolean;
		/** Clé de chiffrement locale active */
		encryptionKey?: string | null;
		/** L'utilisateur courant a-t-il bloqué l'interlocuteur */
		amIBlocked?: boolean;
		/** L'interlocuteur a-t-il bloqué l'utilisateur courant */
		targetBlocked?: boolean;
		/** L'utilisateur courant a-t-il refusé la demande */
		amIRefused?: boolean;
		/** L'interlocuteur a-t-il refusé la demande */
		targetRefused?: boolean;
		/** La demande vers l'interlocuteur est-elle en attente */
		targetPending?: boolean;
		/** La demande reçue est-elle en attente de notre acceptation */
		amIPending?: boolean;
		/** L'utilisateur courant a-t-il déjà envoyé un message dans ce chat */
		hasSentMessages?: boolean;
		/** L'utilisateur a-t-il les droits d'écriture (ex: membre dans groupe non restreint) */
		canWrite?: boolean;
		/** Callback déclenché lors de l'envoi d'un message d'introduction */
		onIntroSent?: (newMessage: ChatMessage) => void;
	}

	let {
		title,
		isEncrypted = false,
		encryptionKey = null,
		amIBlocked = false,
		targetBlocked = false,
		amIRefused = false,
		targetRefused = false,
		targetPending = false,
		amIPending = false,
		hasSentMessages = false,
		canWrite = true,
		onIntroSent
	}: Props = $props();

	let isSubmitting = $state(false);
	let introText = $state('');
	let encryptedIntroPayload = $state('');
	let introFormRef = $state<HTMLFormElement | null>(null);
	let isEncryptionLocked = $derived(Boolean(isEncrypted && !encryptionKey));

	async function handleIntroSubmit() {
		if (isSubmitting || isEncryptionLocked || !introText.trim()) return;
		if (isEncrypted) {
			if (!encryptionKey) return;
			isSubmitting = true;
			try {
				encryptedIntroPayload = await encryptChatMessage(introText.trim(), encryptionKey);
			} catch {
				isSubmitting = false;
				alert('Erreur lors du chiffrement du message.');
				return;
			}
		} else {
			encryptedIntroPayload = introText.trim();
		}
		introFormRef?.requestSubmit();
	}
</script>

{#if amIBlocked}
	<div class="readonly-banner">Vous avez bloqué cet utilisateur.</div>
{:else if targetBlocked}
	<div class="readonly-banner">Cet utilisateur est indisponible.</div>
{:else if amIRefused}
	<div class="readonly-banner">Vous avez refusé cette demande de message.</div>
{:else if targetRefused}
	<div class="readonly-banner">{title} n'a pas accepté votre demande.</div>
{:else if targetPending && !amIPending}
	{#if hasSentMessages}
		<div class="readonly-banner">
			Demande envoyée. En attente de l'approbation de {title}.
		</div>
	{:else}
		<div class="intro-banner">
			<p>
				<strong>{title}</strong> doit accepter votre demande. Envoyez un message d'introduction :
			</p>
		</div>
		<form
			bind:this={introFormRef}
			method="POST"
			action="?/sendMessage"
			class="message-form"
			{@attach enhance(({ formData, cancel }) => {
				if (isEncrypted && !encryptedIntroPayload) {
					cancel();
					handleIntroSubmit();
					return;
				}
				isSubmitting = true;
				formData.set('content', isEncrypted ? encryptedIntroPayload : introText.trim());
				return async ({ result, update }) => {
					if (result.type === 'success' && result.data?.newMessage && onIntroSent) {
						onIntroSent(result.data.newMessage as ChatMessage);
					}
					await update({ reset: true });
					introText = '';
					encryptedIntroPayload = '';
					isSubmitting = false;
				};
			})}
		>
			<input
				type="text"
				bind:value={introText}
				placeholder={isEncryptionLocked
					? 'Entrez la clé dans les infos pour écrire...'
					: "Écrire votre message d'introduction..."}
				required
				disabled={isSubmitting || isEncryptionLocked}
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						handleIntroSubmit();
					}
				}}
			/>
			<button
				type="submit"
				onclick={(e) => {
					e.preventDefault();
					handleIntroSubmit();
				}}
				disabled={isSubmitting || isEncryptionLocked || !introText.trim()}
			>
				Envoyer
			</button>
		</form>
	{/if}
{:else if amIPending}
	<div class="pending-actions-banner">
		<p><strong>{title}</strong> souhaite discuter avec vous.</p>
		<div class="pending-buttons">
			<form
				method="POST"
				action="?/acceptChat"
				{@attach enhance(() => {
					return async ({ update }) => {
						await update();
					};
				})}
			>
				<button type="submit" class="btn-accept-large">Accepter</button>
			</form>
			<form
				method="POST"
				action="?/rejectChat"
				{@attach enhance(() => {
					return async ({ update }) => {
						await update();
					};
				})}
			>
				<button type="submit" class="btn-reject-large">Refuser</button>
			</form>
		</div>
	</div>
{:else if !canWrite}
	<div class="readonly-banner">Seuls les administrateurs peuvent envoyer des messages.</div>
{/if}

<style>
	.readonly-banner {
		flex-shrink: 0;
		padding: 16px;
		text-align: center;
		background: var(--bg-page);
		color: var(--text-muted);
		font-size: 0.9rem;
		font-weight: 500;
		border-top: 1px solid var(--border-subtle);
	}

	.intro-banner {
		padding: 12px 16px;
		background: var(--accent-soft);
		color: var(--accent-text);
		font-size: 0.85rem;
		border-top: 1px solid var(--accent-border);
		text-align: center;
	}

	.intro-banner p {
		margin: 0;
	}

	.message-form {
		display: flex;
		gap: 8px;
		padding: 12px 16px;
		background: var(--bg-surface);
		border-top: 1px solid var(--border-subtle);
	}

	.message-form input {
		flex: 1;
		padding: 10px 16px;
		border: 1px solid var(--border-default);
		border-radius: 20px;
		font-size: 0.95rem;
		outline: none;
	}

	.message-form input:focus {
		border-color: var(--accent);
	}

	.message-form button {
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		padding: 0 20px;
		border-radius: 20px;
		font-weight: bold;
		cursor: pointer;
		transition: background 0.15s ease;
	}

	.message-form button:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.message-form button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.pending-actions-banner {
		padding: 16px;
		background: var(--bg-page);
		border-top: 1px solid var(--border-default);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		text-align: center;
	}

	.pending-actions-banner p {
		margin: 0;
		font-size: 0.95rem;
		color: var(--text-heading);
	}

	.pending-buttons {
		display: flex;
		gap: 12px;
	}

	.btn-accept-large {
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		padding: 8px 24px;
		border-radius: 20px;
		font-weight: 700;
		font-size: 0.9rem;
		cursor: pointer;
		transition: background 0.15s ease;
	}

	.btn-accept-large:hover {
		background: var(--accent-hover);
	}

	.btn-reject-large {
		background: var(--bg-surface);
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
		padding: 8px 24px;
		border-radius: 20px;
		font-weight: 600;
		font-size: 0.9rem;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-reject-large:hover {
		background: var(--danger-soft);
	}
</style>
