<!--
  @component ImageToolbar
  @domain media-editor
  @description Barre d'outils principale de réglages et transformations d'image dans l'éditeur média.
-->
<script lang="ts">
	import type { ImageOverlayItem } from './types';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		activeImage: ImageOverlayItem;
		onCycleShape: () => void;
		onDelete: () => void;
		onValidate: () => void;
	}

	let { activeImage, onCycleShape, onDelete, onValidate }: Props = $props();
</script>

<div class="controls image-toolbar">
	<!-- Ligne 1 : Bouton Forme, Supprimer, Valider -->
	<div class="toolbar-row pickers-row">
		<button
			type="button"
			class="btn-tool"
			onclick={onCycleShape}
			title={t('publish.mediaEditor.cycleShapeTitle')}
		>
			<span class="shape-indicator {activeImage.shape}"></span>
			<span class="tool-label">
				{#if activeImage.shape === 'rounded'}
					{t('publish.mediaEditor.shapeRounded')}
				{:else if activeImage.shape === 'circle'}
					{t('publish.mediaEditor.shapeCircle')}
				{:else}
					{t('publish.mediaEditor.shapeSquare')}
				{/if}
			</span>
		</button>

		<div class="tools-spacer"></div>

		<button
			type="button"
			class="btn-icon danger"
			onclick={onDelete}
			title={t('publish.mediaEditor.deleteImageTitle')}
		>
			<span><Icon name="action.delete" size={16} /></span>
		</button>

		<button
			type="button"
			class="btn-validate"
			onclick={onValidate}
			title={t('publish.mediaEditor.validateImageTitle')}
		>
			<span class="validate-icon"><Icon name="action.check" size={16} color="currentColor" /></span>
			<span class="validate-label">{t('publish.mediaEditor.validate')}</span>
		</button>
	</div>

	<!-- Ligne 2 : Curseurs superposés (Rotation & Taille) -->
	<div class="adjustments-column">
		<div class="slider-box" title={t('publish.mediaEditor.imageRotationTitle')}>
			<span class="slider-tag">{t('publish.mediaEditor.rotationLabel')}</span>
			<input
				type="range"
				min="-180"
				max="180"
				step="1"
				value={activeImage.rotation}
				oninput={(e) => {
					activeImage.rotation = parseInt(e.currentTarget.value, 10);
				}}
			/>
			<button
				type="button"
				class="btn-zero-reset"
				onclick={() => {
					activeImage.rotation = 0;
				}}
				title={t('publish.mediaEditor.resetZeroTitle')}
			>
				{activeImage.rotation}°
			</button>
		</div>

		<div class="slider-box" title={t('publish.mediaEditor.imageSizeTitle')}>
			<span class="slider-tag">{t('publish.mediaEditor.sizeLabel')}</span>
			<input
				type="range"
				min="0.15"
				max="0.85"
				step="0.01"
				value={activeImage.relScale}
				oninput={(e) => {
					activeImage.relScale = parseFloat(e.currentTarget.value);
				}}
			/>
			<span class="slider-val">{Math.round((activeImage.relScale / 0.85) * 100)}%</span>
		</div>
	</div>
</div>

<style>
	.controls {
		flex-shrink: 0;
		background: var(--bg-surface);
		border-top: 1px solid var(--border-default);
	}

	.image-toolbar {
		display: flex;
		flex-direction: column;
		padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px));
		gap: 10px;
		background: var(--bg-surface);
		position: relative;
	}

	@media (min-width: 640px) {
		.image-toolbar {
			padding: 10px 14px;
		}
	}

	.toolbar-row {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
	}

	.pickers-row {
		display: flex;
		gap: 10px;
	}

	.adjustments-column {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
	}

	.tools-spacer {
		flex: 1;
	}

	.btn-tool {
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		color: var(--text-primary);
		padding: 6px 12px;
		border-radius: 20px;
		font-size: 0.8rem;
		font-weight: 500;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		transition:
			background 0.2s,
			border-color 0.2s;
	}
	.btn-tool:hover {
		background: var(--bg-hover);
		border-color: var(--border-strong);
	}

	.shape-indicator {
		width: 14px;
		height: 14px;
		border: 2px solid var(--accent);
		display: inline-block;
		box-sizing: border-box;
	}
	.shape-indicator.rounded {
		border-radius: var(--radius-xs);
	}
	.shape-indicator.circle {
		border-radius: 50%;
	}
	.shape-indicator.square {
		border-radius: 0;
	}

	.btn-icon {
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		color: var(--text-primary);
		width: 34px;
		height: 34px;
		border-radius: 50%;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: background 0.2s;
	}
	.btn-icon:hover {
		background: var(--bg-hover);
	}
	.btn-icon.danger {
		color: var(--danger);
	}
	.btn-icon.danger:hover {
		background: rgba(239, 68, 68, 0.2);
	}

	.btn-validate {
		background: var(--success);
		border: none;
		color: var(--text-on-accent);
		padding: 6px 14px;
		border-radius: 20px;
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		transition:
			opacity 0.2s,
			background 0.2s;
	}
	.btn-validate:hover {
		background: var(--success-hover);
	}

	.slider-box {
		display: flex;
		align-items: center;
		gap: 10px;
		background: rgba(255, 255, 255, 0.05);
		padding: 5px 10px;
		border-radius: var(--radius-md);
	}

	.slider-tag {
		font-size: 0.75rem;
		color: var(--text-muted);
		width: 55px;
		text-transform: uppercase;
		font-weight: 600;
	}

	.slider-val {
		font-size: 0.75rem;
		color: #bbb;
		width: 42px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.btn-zero-reset {
		background: #262626;
		border: 1px solid #404040;
		color: #ddd;
		font-size: 0.75rem;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		cursor: pointer;
		width: 44px;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.btn-zero-reset:hover {
		background: var(--bg-hover);
		color: var(--text-primary);
	}
</style>
