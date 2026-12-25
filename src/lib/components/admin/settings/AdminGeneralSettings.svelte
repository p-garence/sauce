<!--
  @component AdminGeneralSettings
  @domain admin/settings
  @description Formulaire d'édition de l'identité de l'instance (icône/logo/favicon/PWA, nom, description et règles d'utilisation).
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { normalizeInstanceDefaultLocale, SUPPORTED_LOCALES, t } from '#lib/i18n/index.ts';
	import type { InstanceGeneralSettings } from '#lib/types/index.ts';

	interface Props {
		generalSettings: InstanceGeneralSettings;
	}

	let { generalSettings }: Props = $props();

	let instanceName = $derived(generalSettings.instanceName || '');
	let instanceDescription = $derived(generalSettings.instanceDescription || '');
	let instanceRules = $derived(generalSettings.instanceRules || '');
	let defaultLocale = $derived(normalizeInstanceDefaultLocale(generalSettings.defaultLocale));
	let removeIcon: boolean = $derived(Boolean(generalSettings.instanceIconUrl) && false);
	let localPreviewUrl = $state<string | null>(null);
	let isSaving = $state(false);

	let activeIconUrl = $derived(
		removeIcon ? null : localPreviewUrl || generalSettings.instanceIconUrl || null
	);

	function handleIconChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		removeIcon = false;
		if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
		localPreviewUrl = URL.createObjectURL(file);
	}

	onDestroy(() => {
		if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
	});
</script>

<div class="settings-card">
	<div class="card-header">
		<h2 class="card-title">{t('admin.general.cardTitle')}</h2>
		<p class="card-description">
			{t('admin.general.cardDesc')}
		</p>
	</div>

	<form
		method="POST"
		action="?/saveGeneral"
		enctype="multipart/form-data"
		class="settings-form"
		{@attach enhance(() => {
			isSaving = true;
			return async ({ update }) => {
				await update({ reset: false });
				isSaving = false;
				if (localPreviewUrl) {
					URL.revokeObjectURL(localPreviewUrl);
					localPreviewUrl = null;
				}
			};
		})}
	>
		<input type="hidden" name="removeInstanceIcon" value={removeIcon ? 'true' : 'false'} />

		<div class="form-group">
			<label for="instanceIcon" class="form-label">{t('admin.general.iconLabel')}</label>
			<div class="icon-row">
				{#if activeIconUrl}
					<img src={activeIconUrl} alt={t('admin.general.iconPreviewAlt')} class="icon-preview" />
				{:else}
					<div class="icon-placeholder">{t('admin.general.iconDefault')}</div>
				{/if}
				<div class="icon-controls">
					<input
						type="file"
						id="instanceIcon"
						name="instanceIcon"
						accept="image/png,image/jpeg,image/webp,image/svg+xml"
						onchange={handleIconChange}
					/>
					{#if activeIconUrl}
						<button
							type="button"
							class="btn-remove-icon"
							onclick={() => {
								removeIcon = true;
								if (localPreviewUrl) {
									URL.revokeObjectURL(localPreviewUrl);
									localPreviewUrl = null;
								}
							}}
						>
							{t('admin.general.resetIconButton')}
						</button>
					{/if}
				</div>
			</div>
			<span class="field-hint">
				{t('admin.general.iconHint')}
			</span>
		</div>

		<div class="form-group">
			<label for="instanceName" class="form-label">{t('admin.general.nameLabel')}</label>
			<input
				type="text"
				id="instanceName"
				name="instanceName"
				class="form-input"
				maxlength="80"
				placeholder={t('admin.general.namePlaceholder')}
				bind:value={instanceName}
				required
			/>
			<span class="field-hint">
				{t('admin.general.nameHint')}
			</span>
		</div>

		<div class="form-group">
			<label for="instanceDescription" class="form-label">{t('admin.general.descLabel')}</label>
			<textarea
				id="instanceDescription"
				name="instanceDescription"
				class="form-input"
				rows="3"
				maxlength="300"
				placeholder={t('admin.general.descPlaceholder')}
				bind:value={instanceDescription}></textarea>
			<span class="field-hint">
				{t('admin.general.descHint')}
			</span>
		</div>

		<div class="form-group">
			<label for="defaultLocale" class="form-label">
				{t('admin.general.defaultLocaleLabel')}
			</label>
			<select id="defaultLocale" name="defaultLocale" class="form-input" bind:value={defaultLocale}>
				{#each SUPPORTED_LOCALES as loc (loc.code)}
					<option value={loc.code}>{loc.nativeLabel}</option>
				{/each}
				<option value="auto">{t('common.languages.auto')}</option>
			</select>
			<span class="field-hint">
				{t('admin.general.defaultLocaleHint')}
			</span>
		</div>

		<div class="form-group">
			<label for="instanceRules" class="form-label">{t('admin.general.rulesLabel')}</label>
			<textarea
				id="instanceRules"
				name="instanceRules"
				class="form-input"
				rows="6"
				maxlength="8000"
				placeholder={t('admin.general.rulesPlaceholder')}
				bind:value={instanceRules}></textarea>
			<span class="field-hint">
				{t('admin.general.rulesHint')}
			</span>
		</div>

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving || !instanceName.trim()}>
				{isSaving ? t('admin.general.saving') : t('admin.general.saveButton')}
			</button>
		</div>
	</form>
</div>

<style>
	.icon-row {
		display: flex;
		align-items: center;
		gap: 14px;
		flex-wrap: wrap;
	}

	.icon-preview,
	.icon-placeholder {
		width: 60px;
		height: 60px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--border-strong);
		flex-shrink: 0;
	}

	.icon-preview {
		object-fit: cover;
	}

	.icon-placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.72rem;
		color: var(--text-muted);
		background: var(--bg-page);
		text-align: center;
	}

	.icon-controls {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.btn-remove-icon {
		align-self: flex-start;
		padding: 5px 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-secondary);
		font-size: 0.8rem;
		cursor: pointer;
	}
</style>
