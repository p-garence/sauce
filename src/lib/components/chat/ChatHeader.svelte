<script lang="ts">
	/**
	 * @component ChatHeader
	 * @domain chat
	 * @description Barre d'en-tête de conversation directe ou de groupe (avatar, titre, sourdine, suivi utilisateur et menu d'actions).
	 *
	 * @responsibilities
	 * - Afficher l'identité de l'interlocuteur (ou du groupe) avec redirection vers le profil / infos.
	 * - Proposer le bouton de retour avec navigation intelligente.
	 * - Permettre le suivi direct de l'interlocuteur via `FollowButton`.
	 * - Exposer le menu déroulant des actions de chat (sourdine, suppression, blocage).
	 */

	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import FollowButton from '#lib/components/profile/FollowButton.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { MenuAction } from '#lib/types/index.ts';

	interface Props {
		/** Identifiant de la conversation */
		chatId: string;
		/** Type de chat : direct entre deux membres ou groupe */
		type: 'direct' | 'group';
		/** Titre de la conversation (nom de l'utilisateur ou du groupe) */
		title: string;
		/** Image ou avatar associé */
		image?: string | null;
		/** Description optionnelle (pour un groupe) */
		description?: string | null;
		/** Indique si les notifications sont en sourdine */
		isMuted?: boolean;
		/** Indique si la conversation est chiffrée de bout en bout */
		isEncrypted?: boolean;
		/** Identifiant de l'interlocuteur direct */
		otherUserId?: string | null;
		/** Indique si un retour dans l'historique de navigation est possible */
		canGoBack?: boolean;
		/** Actions du menu de conversation */
		chatActions?: MenuAction[];
		/** Callback pour le bouton retour */
		onBack?: (e: MouseEvent) => void;
	}

	let {
		chatId,
		type,
		title,
		image = null,
		description = null,
		isMuted = false,
		isEncrypted = false,
		otherUserId = null,
		canGoBack = false,
		chatActions = [],
		onBack
	}: Props = $props();

	function handleBackClick(e: MouseEvent) {
		if (onBack) {
			onBack(e);
		} else {
			e.preventDefault();

			if (canGoBack) window.history.back();
			else goto(resolve('chat'));
		}
	}
</script>

<header class="chat-header">
	<a
		href={resolve('chat')}
		class="back-btn"
		aria-label={t('chat.room.backAria')}
		onclick={handleBackClick}
	>
		<span class="icon"><Icon name="action.back" size={20} /></span>
	</a>

	<a href={resolve(`chat/${chatId}/infos`)} class="chat-user-info">
		<Avatar src={image} name={title} alt={title} size="40px" />
		<div class="header-text-container">
			<div class="header-title-row">
				<h1 class="header-username">{title}</h1>
				{#if isEncrypted}
					<span class="encrypted-header-badge" title={t('chat.inbox.encryptedBadgeTitle')}>
						<Icon name="status.lock" size={15} />
					</span>
				{/if}
				{#if isMuted}
					<span class="mute-header-badge" title={t('chat.inbox.mutedBadgeTitle')}>
						<Icon name="status.mute" size={14} />
					</span>
				{/if}
			</div>
			{#if type === 'group' && description}
				<span class="header-description">{description}</span>
			{/if}
		</div>
	</a>

	<div class="header-right">
		{#if type === 'direct' && otherUserId}
			<FollowButton targetId={otherUserId} variant="profile" />
		{/if}
		{#if chatActions.length > 0}
			<ActionMenu actions={chatActions} />
		{/if}
	</div>
</header>

<style>
	.chat-header {
		display: flex;
		align-items: center;
		padding: 12px 16px;
		background: var(--bg-surface);
		border-bottom: 1px solid var(--border-subtle);
		flex-shrink: 0;
		gap: 12px;
		z-index: 10;
	}

	.back-btn {
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-primary);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 6px;
		border-radius: 50%;
		text-decoration: none;
	}

	.back-btn:hover {
		background: var(--bg-subtle);
	}

	.chat-user-info {
		display: flex;
		align-items: center;
		gap: 12px;
		flex: 1;
		min-width: 0;
		text-decoration: none;
		color: inherit;
	}

	.header-text-container {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.header-title-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.header-username {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.encrypted-header-badge {
		color: var(--success-text);
		display: flex;
		align-items: center;
	}

	.mute-header-badge {
		color: var(--text-faint);
		display: flex;
		align-items: center;
	}

	.header-description {
		font-size: 0.8rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.header-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}
</style>
