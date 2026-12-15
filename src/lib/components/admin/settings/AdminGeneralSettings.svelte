<!--
  @component AdminGeneralSettings
  @domain admin/settings
  @description Formulaire d'édition de l'identité de l'instance (nom affiché dans le navigateur/PWA et description).
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { InstanceGeneralSettings } from '$lib/types';

	interface Props {
		generalSettings: InstanceGeneralSettings;
	}

	let { generalSettings }: Props = $props();

	let instanceName = $state('');
	let instanceDescription = $state('');
	let isSaving = $state(false);

	$effect(() => {
		instanceName = generalSettings.instanceName || '';
		instanceDescription = generalSettings.instanceDescription || '';
	});
</script>

<div class="settings-card">
	<div class="card-header">
		<h2 class="card-title">Identité de l'instance</h2>
		<p class="card-description">
			Nom affiché dans la barre d'onglet du navigateur, l'écran de connexion, la PWA et la
			fédération.
		</p>
	</div>

	<form
		method="POST"
		action="?/saveGeneral"
		class="settings-form"
		use:enhance={() => {
			isSaving = true;
			return async ({ update }) => {
				await update({ reset: false });
				isSaving = false;
			};
		}}
	>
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

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving || !instanceName.trim()}>
				{isSaving ? 'Enregistrement...' : "Enregistrer l'identité"}
			</button>
		</div>
	</form>
</div>
