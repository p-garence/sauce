<script lang="ts">
	/**
	 * @component MessageReactionBar
	 * @domain chat
	 * @description Barre flottante d'emojis favoris pour réagir rapidement à un message de chat.
	 *
	 * @responsibilities
	 * - Afficher la liste des emojis favoris de l'utilisateur sous forme de boutons animés.
	 * - Proposer un bouton de redirection vers les paramètres d'emojis si aucun favori n'est configuré ou pour en ajouter.
	 * - Fermer la barre lors de la sélection ou d'un clic extérieur.
	 */

	import { resolve } from '$app/paths';
	import type { EmojiItem } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Emoji from '#lib/components/ui/Emoji.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Liste des emojis favoris de l'utilisateur */
		favoriteEmojis?: EmojiItem[];
		/** Alignement de la barre : côté gauche ou droite */
		align?: 'left' | 'right';
		/** Direction d'apparition : au-dessus ('up') ou en-dessous ('down') */
		direction?: 'up' | 'down';
		/** Callback quand un emoji est sélectionné */
		onSelect: (emoji: EmojiItem) => void;
		/** Callback pour fermer la barre */
		onClose: () => void;
	}

	let {
		favoriteEmojis = [],
		align = 'left',
		direction = 'up',
		onSelect,
		onClose
	}: Props = $props();

	function handleBackdropClick(e: MouseEvent) {
		e.stopPropagation();
		onClose();
	}
</script>

<div class="reaction-bar-backdrop" onclick={handleBackdropClick} role="presentation"></div>

<div
	class="reaction-bar {align} {direction}"
	role="toolbar"
	aria-label={t('chat.message.quickReactionsAria')}
>
	{#if favoriteEmojis.length > 0}
		<div class="emojis-list">
			{#each favoriteEmojis as emoji (emoji.id)}
				<button
					type="button"
					class="emoji-btn"
					onclick={(e) => {
						e.stopPropagation();
						onSelect(emoji);
						onClose();
					}}
					title={emoji.name}
				>
					<Emoji src={emoji.url} name={emoji.name} size={30} class="emoji-img" />
				</button>
			{/each}
		</div>

		<a
			href={resolve('parametres?tab=emojis')}
			class="add-favorites-btn"
			title={t('chat.message.manageFavoriteEmojisTitle')}
			onclick={(e) => e.stopPropagation()}
		>
			<Icon name="action.add" size={14} />
		</a>
	{:else}
		<a
			href={resolve('parametres?tab=emojis')}
			class="configure-link"
			onclick={(e) => e.stopPropagation()}
			title={t('chat.message.addFavoriteEmojisTitle')}
		>
			<Icon name="status.tag" size={16} />
			<span>{t('chat.message.configureFavorites')}</span>
		</a>
	{/if}
</div>

<style>
	.reaction-bar-backdrop {
		position: fixed;
		inset: 0;
		z-index: 40;
		background: transparent;
	}

	.reaction-bar {
		position: absolute;
		z-index: 50;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 8px;
		background: var(--bg-surface-glass);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border: 1px solid rgba(0, 0, 0, 0.1);
		border-radius: var(--radius-full);
		box-shadow: var(--shadow-md) 0 1px 4px rgba(0, 0, 0, 0.06);
		user-select: none;
		width: max-content;
		min-width: max-content;
		max-width: calc(100vw - 32px);
		white-space: nowrap;
	}

	/* Direction vers le HAUT (au-dessus du menu d'action / du message) */
	.reaction-bar.up {
		top: auto;
		bottom: 100%;
		margin-bottom: 6px;
		animation: popInUp 0.18s cubic-bezier(0.175, 0.885, 0.32, 1.275);
	}

	/* Direction vers le BAS (en dessous du menu d'action / du message) */
	.reaction-bar.down {
		top: 100%;
		bottom: auto;
		margin-top: 6px;
		animation: popInDown 0.18s cubic-bezier(0.175, 0.885, 0.32, 1.275);
	}

	.reaction-bar.left {
		left: 0;
		right: auto;
	}

	.reaction-bar.right {
		right: 0;
		left: auto;
	}

	@keyframes popInUp {
		from {
			opacity: 0;
			transform: scale(0.8) translateY(6px);
		}
		to {
			opacity: 1;
			transform: scale(1) translateY(0);
		}
	}

	@keyframes popInDown {
		from {
			opacity: 0;
			transform: scale(0.8) translateY(-6px);
		}
		to {
			opacity: 1;
			transform: scale(1) translateY(0);
		}
	}

	.emojis-list {
		display: flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
	}

	.emoji-btn {
		background: none;
		border: none;
		padding: 3px;
		border-radius: 50%;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 36px;
		height: 36px;
		transition: transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
	}

	.emoji-btn:hover,
	.emoji-btn:focus-visible {
		transform: scale(1.3) translateY(-3px);
	}

	.emoji-btn:active {
		transform: scale(1.1);
	}

	.emoji-img {
		pointer-events: none;
	}

	.add-favorites-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--bg-subtle);
		color: var(--text-secondary);
		text-decoration: none;
		transition: all 0.15s ease;
		margin-left: 2px;
		flex-shrink: 0;
	}

	.add-favorites-btn:hover {
		background: var(--bg-hover);
		color: var(--text-primary);
		transform: scale(1.1);
	}

	.configure-link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--accent-hover);
		text-decoration: none;
		border-radius: var(--radius-full);
		transition: background 0.15s ease;
		white-space: nowrap;
	}

	.configure-link:hover {
		background: rgba(2, 132, 199, 0.08);
	}
</style>
