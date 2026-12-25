<script lang="ts">
	/**
	 * @component ChatMessageItem
	 * @domain chat
	 * @description Rendu complet d'une bulle de message dans la conversation (texte riche, vignette story, médias image/vidéo/audio/fichier, édition inline et menu contextuel).
	 *
	 * @responsibilities
	 * - Afficher le contenu selon l'expéditeur (envoyé / reçu, groupe ou direct, mentions en surbrillance).
	 * - Orchestrer les sous-composants média, vignette story, édition inline et réactions.
	 * - Proposer le menu d'actions (réaction, modification et suppression) ainsi que l'appui long mobile.
	 */

	import { page } from '$app/state';
	import { formatFullDate, formatDateISO } from '#lib/dates.ts';
	import { parseStoryReply, type StoryReplyData } from '#lib/stories.ts';
	import type { EmojiItem, MenuAction, ChatMessage } from '#lib/types/index.ts';
	import RichContent from '#lib/components/ui/RichContent.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import MessageReactionBar from '#lib/components/chat/MessageReactionBar.svelte';
	import MessageReactionsModal from '#lib/components/chat/MessageReactionsModal.svelte';
	import ChatMessageMedia from '#lib/components/chat/ChatMessageMedia.svelte';
	import ChatStoryReplyPreview from '#lib/components/chat/ChatStoryReplyPreview.svelte';
	import ChatMessageInlineEditor from '#lib/components/chat/ChatMessageInlineEditor.svelte';
	import Emoji from '#lib/components/ui/Emoji.svelte';
	import { getActiveLocale, t } from '#lib/i18n/index.ts';

	interface Props {
		/** Message affiché */
		message: ChatMessage;
		/** Identifiant de l'utilisateur connecté */
		currentUserId: string;
		/** Nom d'utilisateur de l'utilisateur connecté (pour détecter les mentions) */
		currentUsername?: string;
		/** Type de chat : direct ou groupe */
		chatType: 'direct' | 'group';
		/** Vrai si le message chiffré n'a pas encore pu être déchiffré faute de clé locale */
		isLocked?: boolean;
		/** Vrai si ce message est actuellement en mode édition */
		isEditing?: boolean;
		/** Vrai si l'enregistrement de l'édition est en cours */
		isSavingEdit?: boolean;
		/** Direction d'ouverture du menu déroulant */
		menuDirection?: 'up' | 'auto';
		/** Emojis favoris de l'utilisateur */
		userFavoriteEmojis?: EmojiItem[];
		/** Callback pour basculer une réaction */
		onToggleReaction?: (msg: ChatMessage, emoji: EmojiItem) => void;
		/** Callback déclenché pour entrer en mode édition */
		onStartEdit: (msg: ChatMessage) => void;
		/** Callback pour annuler l'édition */
		onCancelEdit: () => void;
		/** Callback pour enregistrer la modification */
		onSaveEdit: (msg: ChatMessage, content: string) => void;
		/** Callback pour supprimer le message */
		onDelete: (msg: ChatMessage) => void;
		/** Callback pour ouvrir la modale de visualisation de story */
		onOpenStoryModal?: (story: StoryReplyData) => void;
	}

	let {
		message,
		currentUserId,
		currentUsername = '',
		chatType,
		isLocked = false,
		isEditing = false,
		isSavingEdit = false,
		menuDirection = 'auto',
		userFavoriteEmojis,
		onToggleReaction,
		onStartEdit,
		onCancelEdit,
		onSaveEdit,
		onDelete,
		onOpenStoryModal
	}: Props = $props();

	let messageElementRef = $state<HTMLDivElement | null>(null);
	let showReactionBar = $state(false);
	let reactionBarDirection = $state<'up' | 'down'>('up');
	let showReactionsModal = $state(false);
	let longPressTimer: ReturnType<typeof setTimeout> | null = null;
	let pointerStartPos = { x: 0, y: 0 };

	let favoriteEmojisList = $derived.by<EmojiItem[]>(() => {
		if (userFavoriteEmojis && userFavoriteEmojis.length > 0) return userFavoriteEmojis;
		return (page.data?.userFavoriteEmojis as EmojiItem[]) || [];
	});

	let totalReactionsCount = $derived(
		message.reactions?.reduce((sum: number, r) => sum + r.count, 0) || 0
	);

	let hasUserReactedAny = $derived(Boolean(message.reactions?.some((r) => r.hasReacted)));

	function handlePointerDown(e: PointerEvent) {
		if (isDeleted || isEditing) return;
		if (e.button !== 0) return;
		if (e.pointerType === 'mouse') return;
		const target = e.target as HTMLElement;
		if (target.closest('button, a, input, textarea, audio, video, .message-reactions-badge'))
			return;

		pointerStartPos = { x: e.clientX, y: e.clientY };

		longPressTimer = setTimeout(() => {
			if (menuDirection === 'up') {
				reactionBarDirection = 'up';
			} else if (messageElementRef) {
				const rect = messageElementRef.getBoundingClientRect();
				const spaceBelow = window.innerHeight - rect.bottom;
				const spaceAbove = rect.top;
				reactionBarDirection = spaceBelow < 150 && spaceAbove > spaceBelow ? 'up' : 'down';
			} else {
				reactionBarDirection = 'up';
			}
			showReactionBar = true;
			if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
				try {
					navigator.vibrate(30);
				} catch {
					/* ignore */
				}
			}
		}, 420);
	}

	function handlePointerMove(e: PointerEvent) {
		if (!longPressTimer) return;
		const dx = Math.abs(e.clientX - pointerStartPos.x);
		const dy = Math.abs(e.clientY - pointerStartPos.y);
		if (dx > 10 || dy > 10) {
			clearTimeout(longPressTimer);
			longPressTimer = null;
		}
	}

	function handlePointerUp() {
		if (longPressTimer) {
			clearTimeout(longPressTimer);
			longPressTimer = null;
		}
	}

	let isMe = $derived(message.senderId === currentUserId);
	let isDeleted = $derived(message.content === '[deleted]');

	let isEdited = $derived.by(() => {
		if (isDeleted) return false;
		if (!message.updatedAt || !message.createdAt) return false;
		return new Date(message.updatedAt).getTime() - new Date(message.createdAt).getTime() > 1000;
	});

	let isMentioned = $derived(
		Boolean(
			!isDeleted &&
			currentUsername &&
			message.content &&
			message.content.toLowerCase().includes('@' + currentUsername.toLowerCase())
		)
	);

	let replyData = $derived(parseStoryReply(message.content));

	let actions = $derived.by<MenuAction[]>(() => {
		if (isDeleted) return [];
		const list: MenuAction[] = [
			{
				label: t('chat.message.reactAction'),
				onClick: () => {
					showReactionBar = true;
				}
			}
		];
		if (isMe) {
			if (!isLocked) {
				list.push({
					label: t('chat.message.editAction'),
					onClick: () => onStartEdit(message)
				});
			}
			list.push({
				label: t('common.actions.delete'),
				variant: 'danger',
				onClick: () => onDelete(message)
			});
		}
		return list;
	});
</script>

<div
	bind:this={messageElementRef}
	class={[
		'message',
		isMe ? 'sent' : 'received',
		isMentioned && !isLocked && 'mentioned',
		isDeleted && 'deleted',
		isEditing && 'editing',
		{ 'has-reactions': totalReactionsCount > 0, 'reaction-bar-active': showReactionBar }
	]}
	role="group"
	aria-label={t('chat.message.messageFromAria', {
		sender: isMe
			? t('chat.message.senderYou')
			: message.sender?.name || message.sender?.username || t('chat.message.senderFallback')
	})}
	onpointerdown={handlePointerDown}
	onpointermove={handlePointerMove}
	onpointerup={handlePointerUp}
	onpointercancel={handlePointerUp}
>
	{#if !isMe && chatType === 'group'}
		<span class="group-sender">{message.sender?.name || message.sender?.username}</span>
	{/if}

	{#if isDeleted}
		<p class="message-deleted-text"><em>{t('chat.message.deleted')}</em></p>
	{:else if isLocked}
		<p class="message-locked-text">
			<Icon name="status.lock" size={14} />
			<em>{t('chat.message.encrypted')}</em>
		</p>
	{:else if isEditing}
		{#if message.mediaUrl}
			<ChatMessageMedia
				mediaUrl={message.mediaUrl}
				mediaType={message.mediaType}
				mediaName={message.mediaName}
				isSent={isMe}
				compact
			/>
		{/if}

		<ChatMessageInlineEditor
			initialContent={message.content}
			hasMedia={Boolean(message.mediaUrl)}
			isSaving={isSavingEdit}
			onCancel={onCancelEdit}
			onSave={(content) => onSaveEdit(message, content)}
		/>
	{:else}
		{#if replyData.story && onOpenStoryModal}
			<ChatStoryReplyPreview story={replyData.story} isSent={isMe} onOpen={onOpenStoryModal} />
		{/if}

		{#if message.mediaUrl}
			<ChatMessageMedia
				mediaUrl={message.mediaUrl}
				mediaType={message.mediaType}
				mediaName={message.mediaName}
				mediaSize={message.mediaSize}
				isSent={isMe}
			/>
		{/if}

		{#if replyData.text}
			<p><RichContent content={replyData.text} {currentUsername} /></p>
		{/if}
	{/if}

	{#if message.reactions && message.reactions.length > 0}
		<button
			type="button"
			class={['message-reactions-badge', { 'has-user-reacted': hasUserReactedAny }]}
			onclick={(e) => {
				e.stopPropagation();
				showReactionsModal = true;
			}}
			title={t('chat.message.seeReactionsTitle', { count: totalReactionsCount })}
			aria-label={t('chat.message.seeReactionsAria')}
		>
			<span class="reactions-icons">
				{#each message.reactions.slice(0, 3) as reaction (reaction.emojiId)}
					<Emoji
						src={reaction.emojiUrl}
						name={reaction.emojiName}
						size={17}
						class="reaction-badge-img"
					/>
				{/each}
			</span>
			{#if totalReactionsCount > 1}
				<span class="reactions-badge-count">{totalReactionsCount}</span>
			{/if}
		</button>
	{/if}

	<div class="message-footer">
		{#if isEdited}
			<span class="edited-badge" title={formatFullDate(message.updatedAt, { withTime: true })}>
				{t('chat.message.editedBadge')}
			</span>
		{/if}
		<time
			class="time"
			datetime={formatDateISO(message.createdAt)}
			title={formatFullDate(message.createdAt, { withTime: true, withWeekday: true })}
		>
			{new Date(message.createdAt).toLocaleTimeString(
				getActiveLocale() === 'en' ? 'en-US' : 'fr-FR',
				{
					hour: '2-digit',
					minute: '2-digit'
				}
			)}
		</time>
		{#if actions.length > 0 && !isEditing}
			<div class="message-action-menu">
				<ActionMenu
					{actions}
					direction={menuDirection}
					onActionSelected={(action, dir) => {
						reactionBarDirection = dir;
					}}
				/>
				{#if showReactionBar}
					<MessageReactionBar
						favoriteEmojis={favoriteEmojisList}
						align={isMe ? 'right' : 'left'}
						direction={reactionBarDirection}
						onSelect={(emoji) => onToggleReaction?.(message, emoji)}
						onClose={() => (showReactionBar = false)}
					/>
				{/if}
			</div>
		{/if}
	</div>
</div>

<MessageReactionsModal
	isOpen={showReactionsModal}
	onClose={() => (showReactionsModal = false)}
	reactions={message.reactions || []}
	{currentUserId}
	favoriteEmojis={favoriteEmojisList}
	onToggleReaction={(emoji) => onToggleReaction?.(message, emoji)}
/>

<style>
	.message {
		position: relative;
		max-width: 75%;
		min-width: 80px;
		padding: 10px 14px;
		border-radius: 18px;
		word-wrap: break-word;
		touch-action: pan-y;
	}

	.message.reaction-bar-active {
		z-index: 60;
	}

	.message.has-reactions {
		margin-bottom: 16px;
		min-width: 155px;
	}

	.message-reactions-badge {
		position: absolute;
		bottom: -11px;
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 2px 7px;
		border-radius: var(--radius-full);
		background: var(--bg-surface);
		border: 1px solid rgba(0, 0, 0, 0.1);
		box-shadow: var(--shadow-sm);
		cursor: pointer;
		z-index: 5;
		user-select: none;
		line-height: 1;
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}

	.message.sent .message-reactions-badge {
		left: 14px;
		right: auto;
		transform: none;
	}

	.message.sent .message-reactions-badge:hover {
		transform: scale(1.08);
		box-shadow: var(--shadow-md);
	}

	.message.received .message-reactions-badge {
		right: 14px;
		left: auto;
		transform: none;
	}

	.message.received .message-reactions-badge:hover {
		transform: scale(1.08);
		box-shadow: var(--shadow-md);
	}

	.message-reactions-badge.has-user-reacted {
		border-color: #38bdf8;
		background: var(--accent-soft);
	}

	.reactions-icons {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}

	.reactions-badge-count {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--text-secondary);
		margin-left: 2px;
	}

	.message-reactions-badge.has-user-reacted .reactions-badge-count {
		color: var(--accent-hover);
	}

	.message p {
		margin: 0;
		font-size: 0.95rem;
		line-height: 1.4;
	}

	.message-locked-text {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		opacity: 0.85;
	}

	.message .time {
		font-size: 0.72rem;
		font-weight: 500;
		display: inline-block;
		margin: 0;
		line-height: 1;
	}

	.message.sent .time {
		color: var(--text-on-accent);
		text-shadow: 0 1px 1px rgba(0, 0, 0, 0.15);
	}

	.message.received .time {
		color: var(--text-secondary);
	}

	.message.sent {
		align-self: flex-end;
		background: var(--accent);
		color: var(--text-on-accent);
		border-bottom-right-radius: 4px;
	}

	.message.received {
		align-self: flex-start;
		background: var(--bg-hover);
		color: var(--text-heading);
		border-bottom-left-radius: 4px;
	}

	.message.mentioned {
		box-shadow: var(--shadow-focus) 0 4px 12px rgba(14, 165, 233, 0.3);
	}

	.group-sender {
		font-size: 0.7rem;
		font-weight: bold;
		color: var(--accent);
		display: block;
		margin-bottom: 2px;
	}

	.message-footer {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 5px;
	}

	.message.sent .message-footer {
		justify-content: flex-end;
	}

	.message.received .message-footer {
		justify-content: flex-start;
	}

	.message.deleted {
		background: var(--bg-subtle);
		color: var(--text-faint);
		border: 1px dashed var(--border-strong);
	}

	.message.sent.deleted {
		border-bottom-right-radius: 4px;
	}

	.message.received.deleted {
		border-bottom-left-radius: 4px;
	}

	.message-deleted-text {
		margin: 0;
		font-style: italic;
		font-size: 0.9rem;
		color: var(--text-faint);
	}

	.message.deleted .time {
		color: var(--text-faint);
		opacity: 0.8;
	}

	.message.editing {
		min-width: 260px;
		max-width: 85%;
	}

	.message.sent.editing {
		background: var(--accent-hover);
	}

	.edited-badge {
		font-size: 0.68rem;
		font-style: italic;
		opacity: 0.8;
		user-select: none;
	}

	.message.sent .edited-badge {
		color: rgba(255, 255, 255, 0.9);
	}

	.message.received .edited-badge {
		color: var(--text-muted);
	}

	.message-action-menu {
		display: inline-flex;
		align-items: center;
		margin-left: 2px;
		position: relative;
	}

	.message-action-menu :global(.btn-more) {
		width: 20px;
		height: 20px;
		font-size: 0.85rem;
		border-radius: 50%;
		transition:
			opacity 0.15s,
			background 0.15s;
	}

	.message.sent .message-action-menu :global(.btn-more) {
		color: var(--text-on-accent);
		opacity: 0.85;
	}

	.message.received .message-action-menu :global(.btn-more) {
		color: var(--text-secondary);
		opacity: 0.85;
	}

	.message.sent .message-action-menu :global(.btn-more:hover) {
		opacity: 1;
		background: rgba(255, 255, 255, 0.25);
	}

	.message.received .message-action-menu :global(.btn-more:hover) {
		opacity: 1;
		background: rgba(0, 0, 0, 0.08);
	}
</style>
