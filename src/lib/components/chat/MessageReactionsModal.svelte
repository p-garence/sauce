<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import Emoji from '#lib/components/ui/Emoji.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import type { EmojiItem, MessageReactionGroup, MessageReactionUser } from '#lib/types/index.ts';

	interface Props {
		isOpen: boolean;
		onClose: () => void;
		reactions: MessageReactionGroup[];
		currentUserId: string;
		favoriteEmojis?: EmojiItem[];
		onToggleReaction?: (emoji: EmojiItem) => void;
	}

	let {
		isOpen = false,
		onClose,
		reactions = [],
		currentUserId,
		favoriteEmojis = [],
		onToggleReaction
	}: Props = $props();

	let selectedEmojiId = $state<string>('all');

	// Total cumulé de toutes les réactions
	let totalCount = $derived(reactions.reduce((sum, g) => sum + g.count, 0));

	// Liste aplatie de tous les utilisateurs ayant réagi avec l'émoji correspondant
	interface FlatReactionUser extends MessageReactionUser {
		emojiId: string;
		emojiName: string;
		emojiUrl: string;
	}

	let allUsers = $derived.by<FlatReactionUser[]>(() => {
		const list: FlatReactionUser[] = [];
		for (const g of reactions) {
			for (const u of g.users) {
				list.push({
					...u,
					emojiId: g.emojiId,
					emojiName: g.emojiName,
					emojiUrl: g.emojiUrl
				});
			}
		}
		return list;
	});

	let displayedUsers = $derived.by<FlatReactionUser[]>(() => {
		if (selectedEmojiId === 'all') {
			return allUsers;
		}
		const group = reactions.find((g) => g.emojiId === selectedEmojiId);
		if (!group) return [];
		return group.users.map((u) => ({
			...u,
			emojiId: group.emojiId,
			emojiName: group.emojiName,
			emojiUrl: group.emojiUrl
		}));
	});
</script>

<!--
  @component MessageReactionsModal
  @domain chat
  @description Modale affichant la liste des utilisateurs ayant réagi à un message de chat avec filtres par émoji et action de retrait.
-->

<Modal {isOpen} maxWidth="420px" bodyPadding="0" onclose={onClose}>
	{#snippet header()}
		<div class="header-title-box">
			<h3>Réactions</h3>
			{#if totalCount > 0}
				<span class="total-badge">{totalCount}</span>
			{/if}
		</div>
	{/snippet}

	{#if reactions.length > 1}
		<div class="tabs-bar">
			<button
				type="button"
				class={['tab-btn', { active: selectedEmojiId === 'all' }]}
				onclick={() => (selectedEmojiId = 'all')}
			>
				Tous <span class="tab-count">{totalCount}</span>
			</button>

			{#each reactions as g (g.emojiId)}
				<button
					type="button"
					class={['tab-btn', { active: selectedEmojiId === g.emojiId }]}
					onclick={() => (selectedEmojiId = g.emojiId)}
				>
					<Emoji src={g.emojiUrl} name={g.emojiName} size={16} class="tab-emoji-img" />
					<span class="tab-count">{g.count}</span>
				</button>
			{/each}
		</div>
	{/if}

	<div class="reactions-body">
		{#if displayedUsers.length === 0}
			<div class="empty-state">
				<p>Aucune réaction trouvée.</p>
			</div>
		{:else}
			<ul class="users-list">
				{#each displayedUsers as u (u.id + '_' + u.emojiId)}
					<li class="user-row">
						<a href={resolve(`profil/${u.username || ''}`)} class="user-info" onclick={onClose}>
							<Avatar src={u.image} name={u.name} username={u.username} size={38} />

							<div class="names">
								<strong class="display-name">{u.name || u.username}</strong>
								{#if u.username}
									<span class="username">{formatUserHandle(u.username, page.url.host)}</span>
								{/if}
							</div>
						</a>

						<div class="reaction-tag-box">
							<Emoji src={u.emojiUrl} name={u.emojiName} size={24} class="user-reaction-emoji" />
							{#if u.id === currentUserId}
								<button
									type="button"
									class="btn-remove-reaction"
									title="Cliquer pour retirer votre réaction"
									onclick={() => {
										onToggleReaction?.({
											id: u.emojiId,
											name: u.emojiName,
											url: u.emojiUrl
										});
									}}
								>
									Retirer
								</button>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#snippet footer()}
		<div class="quick-react-section">
			<span class="quick-react-label">Réagir :</span>
			{#if favoriteEmojis && favoriteEmojis.length > 0}
				<div class="quick-emojis-row">
					{#each favoriteEmojis as emoji (emoji.id)}
						{const hasThisReaction = $derived(
							reactions.some((r) => r.emojiId === emoji.id && r.hasReacted)
						)}
						<button
							type="button"
							class={['quick-emoji-btn', { active: hasThisReaction }]}
							title={emoji.name}
							onclick={() => onToggleReaction?.(emoji)}
						>
							<Emoji src={emoji.url} name={emoji.name} size={24} class="quick-emoji-img" />
						</button>
					{/each}
				</div>
			{:else}
				<a href={resolve('parametres?tab=emojis')} class="settings-emoji-link" onclick={onClose}>
					Configurer mes favoris
				</a>
			{/if}
		</div>
	{/snippet}
</Modal>

<style>
	.header-title-box {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.header-title-box h3 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.total-badge {
		font-size: var(--text-xs);
		font-weight: 700;
		background: var(--bg-hover);
		color: var(--text-secondary);
		padding: 2px 7px;
		border-radius: 10px;
	}

	.tabs-bar {
		display: flex;
		gap: 6px;
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--bg-subtle);
		overflow-x: auto;
		scrollbar-width: thin;
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 20px;
		padding: 4px 10px;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-secondary);
		cursor: pointer;
		transition: all var(--transition-fast);
		white-space: nowrap;
	}

	.tab-btn:hover {
		background: var(--bg-subtle);
		color: var(--text-primary);
	}

	.tab-btn.active {
		background: var(--accent);
		border-color: var(--accent);
		color: #ffffff;
	}

	.tab-count {
		font-size: var(--text-xs);
		opacity: 0.85;
	}

	.reactions-body {
		padding: var(--space-3) var(--space-4);
		min-height: 140px;
	}

	.empty-state {
		text-align: center;
		padding: 30px 10px;
		color: var(--text-muted);
		font-size: 0.9rem;
	}

	.users-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.user-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 6px var(--space-2);
		border-radius: 10px;
		transition: background var(--transition-fast);
	}

	.user-row:hover {
		background: var(--bg-page);
	}

	.user-info {
		display: flex;
		align-items: center;
		gap: 10px;
		text-decoration: none;
		color: inherit;
		flex: 1;
		min-width: 0;
	}

	.names {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.display-name {
		font-size: 0.88rem;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.username {
		font-size: 0.78rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.reaction-tag-box {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}

	.btn-remove-reaction {
		background: var(--danger-soft);
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
		border-radius: var(--radius-lg);
		padding: 2px var(--space-2);
		font-size: 0.72rem;
		font-weight: 600;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.btn-remove-reaction:hover {
		background: #fca5a5;
		color: var(--danger-text);
	}

	.quick-react-section {
		width: 100%;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: 0.82rem;
	}

	.quick-react-label {
		color: var(--text-muted);
		font-weight: 600;
		flex-shrink: 0;
	}

	.quick-emojis-row {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}

	.quick-emoji-btn {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		border: none;
		background: transparent;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: all 0.15s ease;
		padding: 0;
	}

	.quick-emoji-btn:hover {
		transform: scale(1.25);
		background: rgba(14, 165, 233, 0.12);
	}

	.quick-emoji-btn.active {
		background: rgba(14, 165, 233, 0.2);
		transform: scale(1.15);
	}

	.settings-emoji-link {
		color: var(--accent);
		text-decoration: underline;
		font-weight: 600;
		font-size: 0.82rem;
	}
</style>
