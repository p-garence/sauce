<!--
  @component IconSetEditorModal
  @domain settings/icons
  @description Carte de mosaïque des icônes et formulaire de sauvegarde d'un pack d'icônes personnalisé.
  @responsibilities
    - Afficher la mosaïque de toutes les icônes du système avec indicateur de personnalisation
    - Permettre la sélection d'une icône pour ouverture du sous-éditeur
    - Permettre la saisie du nom et de la description du pack
    - Déclencher la sauvegarde du pack personnalisé dans la bibliothèque
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { IconId } from '#lib/icons/types.ts';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { t } from '#lib/i18n/index.ts';

	interface IconEntry {
		id: IconId;
		label: string;
	}

	/**
	 * Propriétés du composant IconSetEditorModal
	 */
	interface Props {
		/** Liste de toutes les entrées d'icônes éditables */
		icons: IconEntry[];
		/** Identifiant du set en cours d'édition (ou null) */
		editingSetId: string | null;
		/** Nom initial du set */
		initialName?: string;
		/** Description initiale */
		initialDescription?: string;
		/** Au moins une icône a été modifiée par rapport au défaut */
		hasModifiedCustomIcons: boolean;
		/** Callback lors du clic sur une icône de la mosaïque */
		onSelectIcon: (item: IconEntry) => void;
		/** Callback pour enregistrer le pack */
		onSave: (payload: { name: string; description?: string }) => Promise<void> | void;
		/** Callback pour annuler l'édition */
		onCancel: () => void;
	}

	let {
		icons,
		editingSetId,
		initialName = '',
		initialDescription = '',
		hasModifiedCustomIcons,
		onSelectIcon,
		onSave,
		onCancel
	}: Props = $props();

	let setName = $state(untrack(() => initialName));
	let setDescription = $state(untrack(() => initialDescription));
	let isSaving = $state(false);
	let saveErrorMessage = $state<string | null>(null);
	let saveSuccessMessage = $state<string | null>(null);

	$effect(() => {
		setName = initialName;
		setDescription = initialDescription;
		saveErrorMessage = null;
	});

	async function handleSubmit() {
		if (!setName.trim()) {
			saveErrorMessage = t('settings.icons.editorNameRequired');
			return;
		}

		const wasEditing = Boolean(editingSetId);
		isSaving = true;
		saveErrorMessage = null;
		saveSuccessMessage = null;
		try {
			await onSave({
				name: setName.trim(),
				description: setDescription.trim() || undefined
			});
			setName = '';
			setDescription = '';
			saveSuccessMessage = wasEditing
				? t('settings.icons.editorUpdatedSuccess')
				: t('settings.icons.editorSavedSuccess');
		} catch (err: unknown) {
			saveErrorMessage = err instanceof Error ? err.message : t('settings.icons.editorSaveError');
		} finally {
			isSaving = false;
		}
	}
</script>

<div class="editor-scroll-anchor">
	<SettingsCard
		title={editingSetId
			? t('settings.icons.editorEditTitle', { name: setName })
			: t('settings.icons.editorDefaultTitle')}
	>
		<p class="mosaic-hint">
			{t('settings.icons.editorMosaicHint')}
		</p>
		<div class="mosaic-grid">
			{#each icons as item (item.id)}
				{const hasCustom = $derived(Boolean(iconTheme.getCustomIcon(item.id)))}
				<button
					type="button"
					class={['mosaic-tile', { 'has-custom': hasCustom }]}
					onclick={() => onSelectIcon(item)}
					title={t('settings.icons.editorTileTitle', { label: item.label })}
				>
					<Icon name={item.id} size={24} />
					{#if hasCustom}
						<span class="custom-dot" title={t('settings.icons.editorCustomizedTitle')}></span>
					{/if}
				</button>
			{/each}
		</div>

		{#if hasModifiedCustomIcons || editingSetId || saveSuccessMessage}
			<div class="save-set-box">
				<h4 class="save-box-title">
					{editingSetId
						? t('settings.icons.editorSaveBoxEditTitle', { name: setName })
						: t('settings.icons.editorSaveBoxNewTitle')}
				</h4>
				<p class="save-box-desc">
					{editingSetId
						? t('settings.icons.editorSaveBoxEditDesc')
						: t('settings.icons.editorSaveBoxNewDesc')}
				</p>

				{#if saveErrorMessage}
					<div class="alert-error">{saveErrorMessage}</div>
				{/if}
				{#if saveSuccessMessage}
					<div class="alert-success">{saveSuccessMessage}</div>
				{/if}

				<div class="save-inputs-row">
					<input
						type="text"
						class="text-input"
						placeholder={t('settings.icons.editorNamePlaceholder')}
						maxlength="50"
						bind:value={setName}
					/>
					<input
						type="text"
						class="text-input"
						placeholder={t('settings.icons.editorDescPlaceholder')}
						bind:value={setDescription}
					/>
					<div class="save-buttons-row">
						<button
							type="button"
							class="btn-save-pack"
							disabled={isSaving || !setName.trim()}
							onclick={handleSubmit}
						>
							{isSaving
								? t('settings.icons.editorSaving')
								: editingSetId
									? t('settings.icons.editorUpdateButton')
									: t('settings.icons.editorSaveButton')}
						</button>
						{#if editingSetId}
							<button type="button" class="btn-cancel-edit" onclick={onCancel}>
								{t('settings.icons.editorCancelEdit')}
							</button>
						{/if}
					</div>
				</div>
			</div>
		{/if}
	</SettingsCard>
</div>

<style>
	.editor-scroll-anchor {
		scroll-margin-top: 80px;
	}

	.mosaic-hint {
		margin: 0 0 16px 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.mosaic-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
		gap: 8px;
		margin-bottom: 20px;
	}

	.mosaic-tile {
		aspect-ratio: 1;
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		position: relative;
		transition: all 0.15s ease;
		color: var(--text-heading);
		padding: 0;
	}

	.mosaic-tile:hover {
		border-color: var(--accent);
		background: var(--accent-soft);
		transform: translateY(-2px);
		box-shadow: var(--shadow-sm);
	}

	.mosaic-tile.has-custom {
		border-color: #10b981;
		background: var(--success-soft);
	}

	.custom-dot {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--success);
	}

	.save-set-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.save-box-title {
		margin: 0;
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.save-box-desc {
		margin: 0;
		font-size: 0.82rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.save-inputs-row {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.text-input {
		width: 100%;
		padding: 10px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		outline: none;
		background: var(--bg-surface);
		box-sizing: border-box;
	}

	.text-input:focus {
		border-color: var(--accent);
	}

	.save-buttons-row {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}

	.btn-save-pack {
		padding: 10px 18px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn-save-pack:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.btn-save-pack:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.btn-cancel-edit {
		padding: 10px 14px;
		background: var(--bg-surface);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}

	.alert-error {
		padding: 8px 12px;
		background: var(--danger-soft);
		color: var(--danger-text);
		border-radius: var(--radius-sm);
		font-size: 0.82rem;
		font-weight: 600;
	}

	.alert-success {
		padding: 8px 12px;
		background: var(--success-soft);
		color: var(--success-text);
		border-radius: var(--radius-sm);
		font-size: 0.82rem;
		font-weight: 600;
	}
</style>
