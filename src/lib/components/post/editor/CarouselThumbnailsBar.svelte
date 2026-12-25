<script lang="ts">
	/**
	 * @component CarouselThumbnailsBar
	 * @domain post
	 * @description Barre de navigation horizontale des miniatures d'un carrousel en cours d'édition.
	 *
	 * @responsibilities
	 * - Afficher la rangée de miniatures avec indicateur de la slide actuellement sélectionnée.
	 * - Proposer les boutons de réordonnancement (déplacement gauche/droite).
	 * - Fournir les boutons rapides d'ajout d'une nouvelle slide texte ou média.
	 */

	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { EditorCarouselItem } from '#lib/types/index.ts';

	interface Props {
		/** Liste ordonnée des slides du carrousel */
		items: EditorCarouselItem[];
		/** Index de la slide actuellement active (bindable) */
		currentIndex: number;
		/** Callback pour déplacer une slide vers la gauche ou la droite */
		onMove?: (index: number, direction: 'left' | 'right') => void;
		/** Callback déclenchant la sélection de fichier pour ajouter un média */
		onAddMedia?: () => void;
		/** Callback pour ajouter un nouveau panneau de texte */
		onAddText?: () => void;
	}

	let { items, currentIndex = $bindable(0), onMove, onAddMedia, onAddText }: Props = $props();

	function handleMove(index: number, direction: 'left' | 'right') {
		if (onMove) {
			onMove(index, direction);
		} else {
			const targetIndex = direction === 'left' ? index - 1 : index + 1;
			if (targetIndex >= 0 && targetIndex < items.length) {
				const temp = items[index];
				items[index] = items[targetIndex];
				items[targetIndex] = temp;
				currentIndex = targetIndex;
			}
		}
	}
</script>

<div class="carousel-controls">
	<div class="thumbnails">
		{#each items as item, i (item.id)}
			<div class={['thumb-wrapper', { active: i === currentIndex }]}>
				{#if i === currentIndex && i > 0}
					<button
						type="button"
						class="move-btn left"
						onclick={() => handleMove(i, 'left')}
						aria-label={t('publish.slide.moveLeftAria')}
					>
						<Icon name="media.prev" size={14} />
					</button>
				{/if}

				<button
					type="button"
					class="thumb-content"
					onclick={() => (currentIndex = i)}
					aria-label={t('publish.slide.selectSlideAria', { index: i + 1 })}
				>
					{#if item.type === 'text'}
						<div class="thumb-text-icon">Aa</div>
					{:else}
						<img
							src={item.type === 'video' ? '/favicon.svg' : item.url}
							alt={t('publish.slide.thumbnailAlt')}
						/>
					{/if}
				</button>

				{#if i === currentIndex && i < items.length - 1}
					<button
						type="button"
						class="move-btn right"
						onclick={() => handleMove(i, 'right')}
						aria-label={t('publish.slide.moveRightAria')}
					>
						<Icon name="media.next" size={14} />
					</button>
				{/if}
			</div>
		{/each}

		{#if onAddMedia || onAddText}
			<div class="add-buttons-mini">
				{#if onAddMedia}
					<button
						type="button"
						onclick={onAddMedia}
						title={t('publish.slide.addMediaTitle')}
						aria-label={t('publish.slide.addMediaTitle')}
					>
						<Icon name="media.camera" size={16} />
					</button>
				{/if}
				{#if onAddText}
					<button
						type="button"
						onclick={onAddText}
						title={t('publish.slide.addTextTitle')}
						aria-label={t('publish.slide.addTextTitle')}
					>
						Aa
					</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.carousel-controls {
		background: var(--bg-subtle);
		border-top: 1px solid var(--border-default);
		padding: var(--space-3, 12px);
	}

	.thumbnails {
		display: flex;
		gap: 8px;
		overflow-x: auto;
		align-items: center;
	}

	.thumb-wrapper {
		position: relative;
		width: 60px;
		height: 60px;
		border-radius: var(--radius-sm);
		overflow: hidden;
		opacity: 0.5;
		flex-shrink: 0;
	}

	.thumb-wrapper.active {
		opacity: 1;
		border: 2px solid var(--accent);
	}

	.thumb-content {
		width: 100%;
		height: 100%;
		cursor: pointer;
		background: var(--bg-surface);
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		padding: 0;
	}

	.thumb-content img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.thumb-text-icon {
		color: var(--text-primary);
		font-weight: bold;
		font-size: 1.2rem;
	}

	.move-btn {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 20px;
		background: rgba(0, 0, 0, 0.8);
		color: var(--text-on-accent);
		border: none;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2;
	}

	.move-btn.left {
		left: 0;
	}

	.move-btn.right {
		right: 0;
	}

	.add-buttons-mini {
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex-shrink: 0;
	}

	.add-buttons-mini button {
		width: 40px;
		height: 28px;
		background: var(--bg-surface);
		color: var(--text-primary);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-xs);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: bold;
		transition: background 0.15s ease;
	}

	.add-buttons-mini button:hover {
		background: var(--bg-hover);
	}
</style>
