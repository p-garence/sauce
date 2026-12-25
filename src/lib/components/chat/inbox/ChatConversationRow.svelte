<script lang="ts">
	/**
	 * @component ChatConversationRow
	 * @domain chat
	 * @description Ligne de conversation active dans la boîte de réception (avatar, interlocuteur, aperçu du dernier message, statut non-lu et menu contextuel).
	 *
	 * @responsibilities
	 * - Afficher les informations résumées du fil de discussion.
	 * - Indiquer visuellement les messages non-lus et la mise en sourdine.
	 * - Donner accès rapide aux actions de conversation (sourdine, suppression).
	 */

	import { resolve } from '$app/paths';
	import type { ChatContact, MenuAction } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import RichContent from '#lib/components/ui/RichContent.svelte';
	import FormattedDate from '#lib/components/ui/FormattedDate.svelte';
	import { getStoredChatKey, decryptChatMessage } from '#lib/client/utils/chatEncryption.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Contact / conversation à afficher */
		contact: ChatContact;
		/** Actions contextuelles de la discussion */
		actions?: MenuAction[];
	}

	let { contact, actions = [] }: Props = $props();

	let decryptedPreview = $state<string | null>(null);

	$effect(() => {
		const raw = contact.lastMessageContent;
		if (!contact.isEncrypted) {
			decryptedPreview = raw;
			return;
		}
		if (raw === 'Nouvelle conversation' || raw === 'Message supprimé') {
			decryptedPreview = raw;
			return;
		}
		const key = getStoredChatKey(contact.id);
		if (!key) {
			decryptedPreview = null;
			return;
		}
		let cancelled = false;
		decryptChatMessage(raw, key).then((res) => {
			if (!cancelled) {
				decryptedPreview = res;
			}
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<div class="contact-row">
	<a href={resolve(`chat/${contact.id}`)} class="contact-link">
		<Avatar src={contact.image} name={contact.title} alt={contact.title} size="50px" />

		<div class="contact-info">
			<div class="contact-title-row">
				<span class="username {contact.isUnread ? 'unread-text' : ''}">{contact.title}</span>
				{#if contact.isEncrypted}
					<span class="encrypted-badge" title={t('chat.inbox.encryptedBadgeTitle')}>
						<Icon name="status.lock" size={14} />
					</span>
				{/if}
				{#if contact.isMuted}
					<span class="mute-badge" title={t('chat.inbox.mutedBadgeTitle')}>
						<Icon name="status.mute" size={14} />
					</span>
				{/if}
			</div>
			<span class="last-message {contact.isUnread ? 'unread-text' : ''}">
				{#if contact.isEncrypted && decryptedPreview === null}
					<span class="encrypted-preview-placeholder">
						{t('chat.inbox.encryptedPreviewPlaceholder')}
					</span>
				{:else}
					{#if contact.isLastMessageFromMe}
						<span style="font-weight: 500; opacity: 0.7;">{t('chat.inbox.youPrefix')} </span>
					{:else if contact.type === 'group' && contact.lastMessageSenderName}
						<span style="font-weight: 500; opacity: 0.7;">
							{contact.lastMessageSenderName} :
						</span>
					{/if}
					<RichContent content={decryptedPreview ?? contact.lastMessageContent} />
				{/if}
			</span>
		</div>
		{#if contact.isUnread}
			<span class="unread-dot"></span>
		{/if}
		{#if contact.lastMessageTime}
			<FormattedDate date={contact.lastMessageTime} class="contact-time" compact />
		{/if}
	</a>
	{#if actions.length > 0}
		<div class="contact-actions"><ActionMenu {actions} /></div>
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

	.contact-row:hover {
		background: var(--bg-page);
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

	.contact-actions {
		display: flex;
		align-items: center;
		margin-left: 6px;
		flex-shrink: 0;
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

	.username {
		font-weight: 600;
		font-size: 1.1rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text-heading);
	}

	.encrypted-badge {
		color: var(--success-text);
		line-height: 1;
		flex-shrink: 0;
		display: flex;
		align-items: center;
	}

	.mute-badge {
		font-size: 0.85rem;
		opacity: 0.65;
		line-height: 1;
		flex-shrink: 0;
		display: flex;
		align-items: center;
	}

	:global(.contact-time) {
		margin-left: auto;
		font-size: 0.78rem;
		color: var(--text-muted);
		white-space: nowrap;
		flex-shrink: 0;
		line-height: 1;
	}

	.last-message {
		font-size: 0.85rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.encrypted-preview-placeholder {
		font-style: italic;
		color: var(--text-muted);
	}

	.unread-text {
		font-weight: 800;
		color: var(--text-primary);
	}

	.unread-dot {
		width: 10px;
		height: 10px;
		background: var(--accent);
		border-radius: 50%;
		margin-left: 8px;
		flex-shrink: 0;
	}
</style>
