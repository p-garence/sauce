<script lang="ts">
	/**
	 * @component ChatRequestRow
	 * @domain chat
	 * @description Ligne représentant une demande de message ou conversation en attente avec boutons de validation.
	 *
	 * @responsibilities
	 * - Afficher l'identité de l'expéditeur de la requête.
	 * - Proposer les actions directes d'acceptation (`?/acceptChat`) et de refus (`?/rejectChat`).
	 */

	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import type { ChatContact } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Demande de message à afficher */
		contact: ChatContact;
	}

	let { contact }: Props = $props();
</script>

<div class="contact-row pending-row">
	<a href={resolve(`chat/${contact.id}`)} class="contact-link">
		<Avatar src={contact.image} name={contact.title} alt={contact.title} size="50px" />

		<div class="contact-info">
			<div class="contact-title-row">
				<span class="username unread-text">{contact.title}</span>
				{#if contact.isEncrypted}
					<span class="encrypted-badge" title={t('chat.inbox.encryptedBadgeTitle')}>
						<Icon name="status.lock" size={14} />
					</span>
				{/if}
			</div>
			<span class="last-message">
				{contact.isEncrypted ? t('chat.inbox.requestEncrypted') : t('chat.inbox.requestStandard')}
			</span>
		</div>
	</a>
	{#if contact.status === 'pending'}
		<div class="invitation-actions">
			<form action="?/acceptChat" method="POST" {@attach enhance()}>
				<input type="hidden" name="chatId" value={contact.id} />
				<button type="submit" class="btn-accept">{t('chat.inbox.accept')}</button>
			</form>
			<form action="?/rejectChat" method="POST" {@attach enhance()}>
				<input type="hidden" name="chatId" value={contact.id} />
				<button type="submit" class="btn-reject" aria-label={t('chat.inbox.rejectAria')}>
					<Icon name="action.close" size={14} />
				</button>
			</form>
		</div>
	{/if}
</div>

<style>
	.contact-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-radius: var(--radius-lg);
		transition: background 0.2s;
	}

	.pending-row {
		background: var(--bg-page);
		border: 1px dashed var(--border-strong);
	}

	.contact-link {
		display: flex;
		align-items: center;
		gap: 16px;
		text-decoration: none;
		color: inherit;
		flex: 1;
		min-width: 0;
	}

	.contact-info {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		flex: 1;
	}

	.contact-title-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.encrypted-badge {
		color: var(--success-text);
		line-height: 1;
		flex-shrink: 0;
		display: flex;
		align-items: center;
	}

	.username {
		font-weight: 600;
		font-size: 1.1rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text-heading);
	}

	.unread-text {
		font-weight: 800;
		color: var(--text-primary);
	}

	.last-message {
		font-size: 0.85rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.invitation-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: 8px;
	}

	.btn-accept {
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		padding: 6px 12px;
		border-radius: var(--radius-xl);
		font-weight: bold;
		cursor: pointer;
		font-size: 0.8rem;
		transition: background 0.15s;
	}

	.btn-accept:hover {
		background: var(--accent-hover);
	}

	.btn-reject {
		background: var(--bg-subtle);
		color: var(--text-muted);
		border: none;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		font-weight: bold;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: background 0.15s;
	}

	.btn-reject:hover {
		background: var(--danger-soft);
		color: var(--danger-hover);
	}
</style>
