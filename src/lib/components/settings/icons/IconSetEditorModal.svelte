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
	import type { IconCategory, IconId, IconTier } from '#lib/icons/types.ts';
	import { ICON_CATEGORIES } from '#lib/icons/catalog.ts';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { t } from '#lib/i18n/index.ts';

	interface IconEntry {
		id: IconId;
		label: string;
		category: IconCategory;
		tier: IconTier;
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
	let showAdvancedDrawer = $state(false);

	let essentialByCategory = $derived(
		ICON_CATEGORIES.map((cat) => ({
			id: cat.id,
			label: t(cat.labelKey),
			items: icons.filter((i) => i.tier === 'essential' && i.category === cat.id)
		})).filter((g) => g.items.length > 0)
	);

	let advancedIcons = $derived(icons.filter((i) => i.tier === 'advanced'));
	let customizedAdvancedCount = $derived(
		advancedIcons.filter((i) => Boolean(iconTheme.getCustomIcon(i.id))).length
	);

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

		<div class="categories-stack">
			{#each essentialByCategory as group (group.id)}
				<div class="icon-category-block">
					<h4 class="category-title">{group.label}</h4>
					<div class="mosaic-grid">
						{#each group.items as item (item.id)}
							{const hasCustom = $derived(Boolean(iconTheme.getCustomIcon(item.id)))}
							<button
								type="button"
								class={['mosaic-tile', { 'has-custom': hasCustom }]}
								onclick={() => onSelectIcon(item)}
								title={t('settings.icons.editorTileTitle', { label: item.label })}
							>
								<Icon name={item.id} size={22} />
								<span class="tile-label">{item.label}</span>
								{#if hasCustom}
									<span class="custom-dot" title={t('settings.icons.editorCustomizedTitle')}></span>
								{/if}
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>

		{#if advancedIcons.length > 0}
			<div class="advanced-drawer">
				<button
					type="button"
					class="advanced-toggle-btn"
					aria-expanded={showAdvancedDrawer}
					onclick={() => (showAdvancedDrawer = !showAdvancedDrawer)}
				>
					<span>
						{t('settings.icons.editorAdvancedToggle', { count: advancedIcons.length })}
						{#if customizedAdvancedCount > 0}
							<span class="advanced-badge">{customizedAdvancedCount}</span>
						{/if}
					</span>
					<span class="drawer-chevron">{showAdvancedDrawer ? '▴' : '▾'}</span>
				</button>

				{#if showAdvancedDrawer}
					<div class="mosaic-grid advanced-grid">
						{#each advancedIcons as item (item.id)}
							{const hasCustom = $derived(Boolean(iconTheme.getCustomIcon(item.id)))}
							<button
								type="button"
								class={['mosaic-tile', { 'has-custom': hasCustom }]}
								onclick={() => onSelectIcon(item)}
								title={t('settings.icons.editorTileTitle', { label: item.label })}
							>
								<Icon name={item.id} size={22} />
								<span class="tile-label">{item.label}</span>
								{#if hasCustom}
									<span class="custom-dot" title={t('settings.icons.editorCustomizedTitle')}></span>
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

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

	.categories-stack {
		display: flex;
		flex-direction: column;
		gap: 16px;
		margin-bottom: 16px;
	}

	.icon-category-block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.category-title {
		margin: 0;
		font-size: 0.78rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
	}

	.mosaic-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 8px;
	}

	.mosaic-tile {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		cursor: pointer;
		position: relative;
		transition: all 0.15s ease;
		color: var(--text-heading);
		padding: 10px 6px 8px;
		min-height: 70px;
	}

	.tile-label {
		font-size: 0.7rem;
		line-height: 1.15;
		text-align: center;
		color: var(--text-secondary);
		word-break: break-word;
		max-width: 100%;
	}

	.advanced-drawer {
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--bg-page);
		margin-bottom: 20px;
		overflow: hidden;
	}

	.advanced-toggle-btn {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		background: transparent;
		border: none;
		color: var(--text-primary);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.advanced-toggle-btn:hover {
		background: var(--bg-subtle);
	}

	.advanced-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		margin-left: 6px;
		padding: 1px 6px;
		border-radius: var(--radius-full);
		background: var(--success-soft);
		color: var(--success-text);
		font-size: 0.72rem;
		font-weight: 700;
	}

	.drawer-chevron {
		color: var(--text-muted);
		font-size: 0.85rem;
	}

	.advanced-grid {
		padding: 12px;
		border-top: 1px solid var(--border-subtle);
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
