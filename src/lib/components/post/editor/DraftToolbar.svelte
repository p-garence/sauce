<!--
  @component DraftToolbar
  @domain post
  @description Barre d'actions des brouillons dans l'éditeur de publication (ouvrir un brouillon, sauvegarder le brouillon en cours).
  @responsibilities
  - Afficher le nombre de brouillons enregistrés et permettre l'ouverture du modal des brouillons.
  - Permettre la sauvegarde du post en cours en brouillon serveur.
  - Indiquer visuellement lorsqu'un brouillon serveur est en cours d'édition.
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		draftsCount: number;
		activeDraftId: string | null;
		canSave: boolean;
		isSaving: boolean;
		onOpenDrafts: () => void;
		onSaveDraft: () => void;
	}

	let { draftsCount, activeDraftId, canSave, isSaving, onOpenDrafts, onSaveDraft }: Props =
		$props();
</script>

<div class="draft-toolbar">
	<div class="draft-buttons">
		<button type="button" class="btn-draft-open" onclick={onOpenDrafts}>
			<span class="btn-icon"><Icon name="action.edit" size={16} /></span>
			<span class="btn-text">{t('publish.drafts.openButton')}</span>
			{#if draftsCount > 0}
				<span class="draft-count">{draftsCount}</span>
			{/if}
		</button>

		<button
			type="button"
			class="btn-draft-save"
			onclick={onSaveDraft}
			disabled={!canSave || isSaving}
		>
			<span class="btn-text">
				{isSaving ? t('publish.drafts.saving') : t('publish.drafts.saveButton')}
			</span>
		</button>
	</div>

	{#if activeDraftId}
		<div class="active-draft-row">
			<span class="active-draft-badge">{t('publish.drafts.activeBadge')}</span>
		</div>
	{/if}
</div>

<style>
	.draft-toolbar {
		padding: var(--space-3, 12px) var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-surface);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.draft-buttons {
		display: flex;
		gap: 10px;
	}

	.btn-draft-open,
	.btn-draft-save {
		flex: 1;
		padding: var(--space-3, 12px);
		background: var(--bg-default);
		border: none;
		border-radius: var(--space-2, 8px);
		font-family: inherit;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text-default);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		line-height: 1;
		transition:
			background-color 0.15s ease,
			opacity 0.15s ease;
	}

	.btn-draft-open:hover,
	.btn-draft-save:hover:not(:disabled) {
		background: var(--bg-hover);
	}

	.btn-draft-save:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.btn-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		line-height: 1;
		flex-shrink: 0;
	}

	.btn-text {
		display: inline-flex;
		align-items: center;
		line-height: 1;
	}

	.draft-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: var(--radius-full);
		background: var(--primary);
		color: var(--text-on-accent);
		font-size: 0.72rem;
		font-weight: 700;
		line-height: 1;
	}

	.active-draft-row {
		display: flex;
		align-items: center;
	}

	.active-draft-badge {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--primary);
		background: rgba(14, 165, 233, 0.1);
		padding: 4px 10px;
		border-radius: var(--radius-full);
	}
</style>
