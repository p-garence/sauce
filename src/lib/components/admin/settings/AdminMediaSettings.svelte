<!--
  @component AdminMediaSettings
  @domain admin
  @description Gestion des paramètres multimédias : tailles maximales d'upload, quotas disque par utilisateur, délai de grâce des orphelins et durée des stories.
  @responsibilities
    - Ajuster la taille maximale autorisée par fichier uploadé (images, vidéos, audio, documents).
    - Régler le quota de stockage disque standard attribué aux utilisateurs.
    - Configurer la durée de vie des stories et le délai de purge des fichiers orphelins.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { InstanceMediaSettings } from '#lib/types/index.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Paramètres médias actuels de l'instance */
		mediaSettings: InstanceMediaSettings;
	}

	let { mediaSettings }: Props = $props();
	let isSaving = $state(false);

	// svelte-ignore state_referenced_locally
	let maxMediaSizeMb = $state(mediaSettings.maxMediaSizeMb);
	// svelte-ignore state_referenced_locally
	let defaultStorageQuotaGb = $state(
		Math.round((mediaSettings.defaultStorageQuotaBytes / (1024 * 1024 * 1024)) * 10) / 10
	);
	// svelte-ignore state_referenced_locally
	let orphanGracePeriodHours = $state(mediaSettings.orphanGracePeriodHours);
	// svelte-ignore state_referenced_locally
	let storyDurationHours = $state(mediaSettings.storyDurationHours);

	$effect(() => {
		maxMediaSizeMb = mediaSettings.maxMediaSizeMb;
		defaultStorageQuotaGb =
			Math.round((mediaSettings.defaultStorageQuotaBytes / (1024 * 1024 * 1024)) * 10) / 10;
		orphanGracePeriodHours = mediaSettings.orphanGracePeriodHours;
		storyDurationHours = mediaSettings.storyDurationHours;
	});
</script>

<div class="settings-card">
	<div class="card-header">
		<h2 class="card-title">{t('admin.media.cardTitle')}</h2>
		<p class="card-description">
			{t('admin.media.cardDesc')}
		</p>
	</div>

	<form
		method="POST"
		action="?/saveMedia"
		{@attach enhance(() => {
			isSaving = true;
			return async ({ update }) => {
				await update({ reset: false });
				isSaving = false;
			};
		})}
		class="settings-form"
	>
		<div class="form-grid">
			<div class="form-group">
				<label for="maxMediaSizeMb" class="form-label">
					{t('admin.media.maxMediaSizeLabel')}
				</label>
				<input
					type="number"
					id="maxMediaSizeMb"
					name="maxMediaSizeMb"
					class="form-input"
					min="1"
					max="5000"
					bind:value={maxMediaSizeMb}
					required
				/>
				<span class="field-hint">
					{t('admin.media.maxMediaSizeHint')}
				</span>
			</div>

			<div class="form-group">
				<label for="defaultStorageQuotaGb" class="form-label">
					{t('admin.media.defaultQuotaLabel')}
				</label>
				<input
					type="number"
					id="defaultStorageQuotaGb"
					name="defaultStorageQuotaGb"
					class="form-input"
					min="0.1"
					max="100"
					step="0.1"
					bind:value={defaultStorageQuotaGb}
					required
				/>
				<span class="field-hint">
					{t('admin.media.defaultQuotaHint')}
				</span>
			</div>

			<div class="form-group">
				<label for="orphanGracePeriodHours" class="form-label">
					{t('admin.media.orphanGraceLabel')}
				</label>
				<input
					type="number"
					id="orphanGracePeriodHours"
					name="orphanGracePeriodHours"
					class="form-input"
					min="1"
					max="168"
					bind:value={orphanGracePeriodHours}
					required
				/>
				<span class="field-hint">
					{t('admin.media.orphanGraceHint')}
				</span>
			</div>

			<div class="form-group">
				<label for="storyDurationHours" class="form-label">
					{t('admin.media.storyDurationLabel')}
				</label>
				<input
					type="number"
					id="storyDurationHours"
					name="storyDurationHours"
					class="form-input"
					min="1"
					max="168"
					bind:value={storyDurationHours}
					required
				/>
				<span class="field-hint">
					{t('admin.media.storyDurationHint')}
				</span>
			</div>
		</div>

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving}>
				{isSaving ? t('admin.media.saving') : t('admin.media.saveButton')}
			</button>
		</div>
	</form>
</div>
