<!--
  @component AdminGeneralSettings
  @domain admin/settings
  @description Formulaire d'édition de l'identité de l'instance (icône/logo/favicon/PWA, nom, description et règles d'utilisation).
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import type { InstanceGeneralSettings } from '#lib/types/index.ts';

	interface Props {
		generalSettings: InstanceGeneralSettings;
	}

	let { generalSettings }: Props = $props();

	let instanceName = $derived(generalSettings.instanceName || '');
	let instanceDescription = $derived(generalSettings.instanceDescription || '');
	let instanceRules = $derived(generalSettings.instanceRules || '');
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
		<h2 class="card-title">Identité de l'instance</h2>
		<p class="card-description">
			Icône (logo, favicon et icône d'application), nom, description et règles d'utilisation de
			votre instance.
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
			<label for="instanceIcon" class="form-label">Icône de l'instance</label>
			<div class="icon-row">
				{#if activeIconUrl}
					<img src={activeIconUrl} alt="Aperçu de l'icône" class="icon-preview" />
				{:else}
					<div class="icon-placeholder">Par défaut</div>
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
							Réinitialiser l'icône par défaut
						</button>
					{/if}
				</div>
			</div>
			<span class="field-hint">
				Remplace le logo, le favicon du navigateur et l'icône de l'application installée (PWA).
			</span>
		</div>

		<div class="form-group">
			<label for="instanceName" class="form-label">Nom de l'instance</label>
			<input
				type="text"
				id="instanceName"
				name="instanceName"
				class="form-input"
				maxlength="80"
				placeholder="Ex: Le réseau démo"
				bind:value={instanceName}
				required
			/>
			<span class="field-hint">
				Affiché dans le titre de l'onglet du navigateur et sur la page de connexion.
			</span>
		</div>

		<div class="form-group">
			<label for="instanceDescription" class="form-label">Description</label>
			<textarea
				id="instanceDescription"
				name="instanceDescription"
				class="form-input"
				rows="3"
				maxlength="300"
				placeholder="Courte présentation de votre réseau..."
				bind:value={instanceDescription}></textarea>
			<span class="field-hint">
				Affichée sur l'écran de connexion et dans les métadonnées publiques de l'instance.
			</span>
		</div>

		<div class="form-group">
			<label for="instanceRules" class="form-label">Règles d'utilisation (optionnel)</label>
			<textarea
				id="instanceRules"
				name="instanceRules"
				class="form-input"
				rows="6"
				maxlength="8000"
				placeholder="Ex: Respect mutuel, pas de spam, modération bienveillante..."
				bind:value={instanceRules}></textarea>
			<span class="field-hint">
				Accessibles via un bouton dédié sur la page de connexion et dans Paramètres → Instance
				(/regles).
			</span>
		</div>

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving || !instanceName.trim()}>
				{isSaving ? 'Enregistrement...' : "Enregistrer l'identité"}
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
