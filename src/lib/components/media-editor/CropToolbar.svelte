<!--
  @component CropToolbar
  @domain media-editor
  @description Barre d'outils de recadrage et de ratio d'aspect dans l'éditeur média.
-->
<script lang="ts">
	interface Props {
		zoom: number;
		canUndo: boolean;
		canRedo: boolean;
		onZoomChange: (zoom: number) => void;
		onZoomCommit?: () => void;
		onAddText: () => void;
		onStartDrawing: () => void;
		onAddImage?: (file: File) => void;
		onUndo: () => void;
		onRedo: () => void;
	}

	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		zoom,
		canUndo,
		canRedo,
		onZoomChange,
		onZoomCommit,
		onAddText,
		onStartDrawing,
		onAddImage,
		onUndo,
		onRedo
	}: Props = $props();

	let fileInputRef = $state<HTMLInputElement>();

	function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		if (input.files && input.files[0]) {
			onAddImage?.(input.files[0]);
			input.value = '';
		}
	}
</script>

<div class="controls standard-controls">
	<!-- Ligne 1 : Slider Zoom plein écran -->
	<div class="slider-row">
		<span class="icon"><Icon name="action.search" size={16} /></span>
		<input
			type="range"
			min="0.5"
			max="3"
			step="0.01"
			value={zoom}
			oninput={(e) => onZoomChange(parseFloat(e.currentTarget.value))}
			onchange={() => onZoomCommit?.()}
		/>
	</div>

	<!-- Ligne 2 : Boutons d'outils positionnés en dessous du slider -->
	<div class="tools-under-slider">
		<button
			type="button"
			class="btn-tool"
			onclick={onAddText}
			title={t('publish.mediaEditor.addTextTitle')}
		>
			<span class="tool-icon"><Icon name="media.text" size={16} /></span>
			<span class="tool-label">{t('publish.mediaEditor.textLabel')}</span>
		</button>

		{#if onAddImage}
			<button
				type="button"
				class="btn-tool"
				onclick={() => fileInputRef?.click()}
				title={t('publish.mediaEditor.addOverlayImageTitle')}
			>
				<span class="tool-icon"><Icon name="media.image" size={16} /></span>
				<span class="tool-label">{t('publish.mediaEditor.imageLabel')}</span>
			</button>
			<input
				bind:this={fileInputRef}
				type="file"
				accept="image/*"
				style="display: none;"
				onchange={handleFileSelect}
			/>
		{/if}

		<button
			type="button"
			class="btn-tool"
			onclick={onStartDrawing}
			title={t('publish.mediaEditor.drawOnImageTitle')}
		>
			<span class="tool-icon"><Icon name="action.edit" size={16} /></span>
			<span class="tool-label">{t('publish.mediaEditor.drawLabel')}</span>
		</button>

		<div class="tools-spacer"></div>

		<button
			type="button"
			class="btn-tool btn-undo"
			onclick={onUndo}
			disabled={!canUndo}
			title={t('publish.mediaEditor.undoTitle')}
		>
			<span class="tool-icon"><Icon name="media.prev" size={16} /></span>
			<span class="tool-label">{t('publish.mediaEditor.undoLabel')}</span>
		</button>

		<button
			type="button"
			class="btn-tool btn-redo"
			onclick={onRedo}
			disabled={!canRedo}
			title={t('publish.mediaEditor.redoTitle')}
		>
			<span class="tool-icon"><Icon name="media.next" size={16} /></span>
			<span class="tool-label">{t('publish.mediaEditor.redoLabel')}</span>
		</button>
	</div>
</div>

<style>
	.controls {
		flex-shrink: 0;
		background: var(--bg-surface);
		border-top: 1px solid var(--border-default);
	}

	.standard-controls {
		display: flex;
		flex-direction: column;
		padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px));
		gap: 10px;
	}

	@media (min-width: 640px) {
		.standard-controls {
			padding: 10px 16px;
		}
	}

	.slider-row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
	}

	.icon {
		font-size: 1.15rem;
		flex-shrink: 0;
	}

	.tools-under-slider {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
	}

	.tools-spacer {
		flex: 1;
	}

	.btn-tool {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		color: var(--text-primary);
		padding: 8px 12px;
		border-radius: 18px;
		font-size: 0.88rem;
		font-weight: 500;
		cursor: pointer;
		min-height: 40px;
		transition: all 0.15s ease;
		white-space: nowrap;
	}
	.btn-tool:hover:not(:disabled) {
		background: var(--bg-hover);
		border-color: var(--border-strong);
	}
	.btn-tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.tool-icon {
		font-size: 1rem;
	}

	@media (max-width: 540px) {
		.tool-label {
			display: none;
		}

		.btn-tool {
			padding: 8px;
			min-width: 42px;
			width: 42px;
			height: 42px;
			justify-content: center;
			border-radius: 10px;
		}

		.tools-under-slider {
			gap: 10px;
		}
	}
</style>
