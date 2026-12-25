<!--
  @component IconItemEditModal
  @domain settings/icons
  @description Modale d'édition ciblée d'une icône individuelle dans le thème personnalisé.
  @responsibilities
    - Afficher l'aperçu agrandi de l'icône sélectionnée
    - Permettre le téléversement d'un SVG ou d'une image de remplacement
    - Permettre de basculer vers le thème personnalisé
    - Permettre de rétablir l'icône par défaut
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import type { IconId } from '#lib/icons/types.ts';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { t } from '#lib/i18n/index.ts';

	interface IconEntry {
		id: IconId;
		label: string;
	}

	/**
	 * Propriétés du composant IconItemEditModal
	 */
	interface Props {
		/** Entrée d'icône en cours d'édition */
		icon: IconEntry;
		/** Callback pour fermer la modale */
		onClose: () => void;
		/** Callback lors du choix d'un fichier */
		onFileSelected: (e: Event) => void;
		/** Callback pour rétablir l'icône par défaut */
		onReset: (iconId: IconId) => void;
	}

	let { icon, onClose, onFileSelected, onReset }: Props = $props();

	let fileInputRef = $state<HTMLInputElement | null>(null);
	let isUploading = $state(false);

	async function handleFileChange(e: Event) {
		isUploading = true;
		try {
			await onFileSelected(e);
		} finally {
			isUploading = false;
		}
	}
</script>

<Modal
	isOpen={true}
	title={t('settings.icons.itemModalTitle', { label: icon.label })}
	maxWidth="360px"
	bodyPadding="24px 16px"
	onclose={onClose}
>
	<div class="icon-edit-body">
		<div class="preview-bubble">
			<Icon name={icon.id} size={48} />
		</div>

		{#if iconTheme.pack === 'sauce' && iconTheme.getCustomIcon(icon.id)}
			<span class="status-pill custom">{t('settings.icons.statusCustomActive')}</span>
		{:else if iconTheme.getCustomIcon(icon.id)}
			<span class="status-pill in-memory">{t('settings.icons.statusInMemory')}</span>
		{:else}
			<span class="status-pill default">{t('settings.icons.statusDefault')}</span>
		{/if}

		<input
			type="file"
			accept="image/svg+xml,image/png,image/jpeg,image/webp,.svg,.png"
			bind:this={fileInputRef}
			onchange={handleFileChange}
			style="display: none;"
		/>

		<div class="modal-actions">
			<button
				type="button"
				class="btn-action-primary"
				disabled={isUploading}
				onclick={() => fileInputRef?.click()}
			>
				{isUploading ? t('settings.icons.uploading') : t('settings.icons.chooseSvgOrImage')}
			</button>

			{#if iconTheme.pack !== 'sauce' && iconTheme.getCustomIcon(icon.id)}
				<button
					type="button"
					class="btn-action-switch-custom"
					onclick={() => iconTheme.setPack('sauce')}
				>
					{t('settings.icons.switchToCustom')}
				</button>
			{/if}

			{#if iconTheme.getCustomIcon(icon.id)}
				<button type="button" class="btn-action-secondary" onclick={() => onReset(icon.id)}>
					{t('settings.icons.resetDefault')}
				</button>
			{/if}
		</div>
	</div>
</Modal>

<style>
	.icon-edit-body {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-4);
	}

	.preview-bubble {
		width: 80px;
		height: 80px;
		border-radius: 20px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-primary);
	}

	.status-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 3px 10px;
		border-radius: var(--radius-lg);
	}

	.status-pill.custom {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.status-pill.in-memory {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.status-pill.default {
		background: var(--bg-subtle);
		color: var(--text-muted);
	}

	.modal-actions {
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		margin-top: 8px;
	}

	.btn-action-primary {
		width: 100%;
		padding: 12px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: 10px;
		font-size: 0.9rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.15s ease;
	}

	.btn-action-primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.btn-action-primary:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.btn-action-switch-custom {
		width: 100%;
		padding: 10px;
		background: var(--success-soft);
		color: var(--success-text);
		border: 1px solid var(--success-border);
		border-radius: 10px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-action-switch-custom:hover {
		background: var(--success-soft);
	}

	.btn-action-secondary {
		width: 100%;
		padding: 10px;
		background: var(--bg-page);
		color: var(--danger);
		border: 1px solid var(--danger-border);
		border-radius: 10px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-action-secondary:hover {
		background: var(--danger-soft);
	}
</style>
