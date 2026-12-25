<!--
  @component GroupCreateCard
  @domain settings/groups
  @description Carte et formulaire de création d'un nouveau groupe de visibilité.
  @responsibilities
    - Saisir le nom du groupe
    - Choisir la couleur représentative via une palette
    - Choisir l'icône représentative parmi la liste prédéfinie
    - Soumettre l'action serveur ?/createGroup avec gestion d'état et reset
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { IconId } from '#lib/icons/types.ts';
	import { t } from '#lib/i18n/index.ts';

	const GROUP_ICON_OPTIONS = $derived<{ id: IconId | ''; label: string }[]>([
		{ id: '', label: t('settings.groups.iconNone') },
		{ id: 'status.users', label: t('settings.groups.iconGroup') },
		{ id: 'action.like', label: t('settings.groups.iconHeart') },
		{ id: 'status.lock', label: t('settings.groups.iconPrivate') },
		{ id: 'status.visibility', label: t('settings.groups.iconEye') },
		{ id: 'action.message', label: t('settings.groups.iconMessage') },
		{ id: 'status.tag', label: t('settings.groups.iconTag') },
		{ id: 'status.palette', label: t('settings.groups.iconPalette') },
		{ id: 'media.camera', label: t('settings.groups.iconPhoto') },
		{ id: 'media.video', label: t('settings.groups.iconVideo') },
		{ id: 'nav.feed', label: t('settings.groups.iconHome') },
		{ id: 'nav.explore', label: t('settings.groups.iconCompass') },
		{ id: 'nav.notifications', label: t('settings.groups.iconBell') },
		{ id: 'action.check', label: t('settings.groups.iconCheck') }
	]);

	let isSubmitting = $state(false);
	let errorMessage = $state('');
	let groupName = $state('');
	let selectedColor = $state('#10b981');
	let selectedIcon = $state<IconId | ''>('');

	function resetForm() {
		groupName = '';
		selectedColor = '#10b981';
		selectedIcon = '';
		errorMessage = '';
	}
</script>

<div class="create-box">
	<h3>{t('settings.groups.createTitle')}</h3>
	<form
		method="POST"
		action="?/createGroup"
		{@attach enhance(() => {
			isSubmitting = true;
			errorMessage = '';
			return async ({ result, update }) => {
				isSubmitting = false;
				if (result.type === 'success') {
					resetForm();
				} else if (result.type === 'failure') {
					errorMessage = (result.data?.error as string) || t('settings.groups.createErrorFallback');
				}
				await update({ reset: false });
			};
		})}
	>
		<input type="hidden" name="icon" value={selectedIcon} />

		<div class="form-row">
			<label for="create_group_name" class="label-text">{t('settings.groups.nameLabel')}</label>
			<input
				id="create_group_name"
				type="text"
				name="name"
				bind:value={groupName}
				placeholder={t('settings.groups.namePlaceholder')}
				required
				maxlength="50"
			/>
		</div>

		<div class="form-row">
			<label class="color-picker-label">
				<span class="label-text">{t('settings.groups.colorLabel')}</span>
				<div class="color-input-wrapper">
					<input type="color" name="color" bind:value={selectedColor} class="color-input" />
					<span class="color-hex">{selectedColor.toUpperCase()}</span>
				</div>
			</label>
		</div>

		<div class="form-row">
			<span class="label-text">{t('settings.groups.iconOptionalLabel')}</span>
			<div class="icon-selector-grid">
				{#each GROUP_ICON_OPTIONS as opt (opt.id)}
					<button
						type="button"
						class={['icon-option-btn', { active: selectedIcon === opt.id }]}
						onclick={() => (selectedIcon = opt.id)}
						title={opt.label}
					>
						{#if opt.id}
							<Icon name={opt.id} size={18} />
						{:else}
							<span class="no-icon-label">∅</span>
						{/if}
						<span class="opt-name">{opt.label}</span>
					</button>
				{/each}
			</div>
		</div>

		{#if errorMessage}
			<div class="error-msg">{errorMessage}</div>
		{/if}

		<button type="submit" class="btn-create" disabled={isSubmitting || !groupName.trim()}>
			{isSubmitting ? t('settings.groups.creating') : t('settings.groups.createButton')}
		</button>
	</form>
</div>

<style>
	.create-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		padding: 20px;
		border-radius: var(--radius-xl);
	}
	h3 {
		margin: 0 0 16px 0;
		font-size: 1.1rem;
		color: var(--text-secondary);
	}
	.form-row {
		margin-bottom: 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	input[type='text'] {
		width: 100%;
		padding: 12px 16px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		font-size: 1rem;
		outline: none;
		box-sizing: border-box;
	}
	input[type='text']:focus {
		border-color: var(--accent);
	}
	.icon-selector-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
		gap: 8px;
		margin-top: 4px;
	}
	.icon-option-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 8px 4px;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		cursor: pointer;
		color: var(--text-secondary);
		transition: all 0.15s ease;
		font-family: inherit;
	}
	.icon-option-btn:hover {
		background: var(--bg-subtle);
		border-color: var(--border-strong);
	}
	.icon-option-btn.active {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent-hover);
		font-weight: 600;
	}
	.no-icon-label {
		font-size: 1.1rem;
		line-height: 1;
		color: var(--text-faint);
	}
	.opt-name {
		font-size: 0.72rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}
	.color-picker-label {
		display: flex;
		flex-direction: column;
		gap: 8px;
		cursor: pointer;
	}
	.label-text {
		font-weight: 600;
		font-size: 0.9rem;
		color: var(--text-secondary);
	}
	.color-input-wrapper {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 12px;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		width: fit-content;
	}
	.color-input {
		-webkit-appearance: none;
		-moz-appearance: none;
		appearance: none;
		width: 32px;
		height: 32px;
		background-color: transparent;
		border: none;
		cursor: pointer;
		padding: 0;
	}
	.color-input::-webkit-color-swatch {
		border-radius: 50%;
		border: 2px solid var(--border-default);
	}
	.color-input::-moz-color-swatch {
		border-radius: 50%;
		border: 2px solid var(--border-default);
	}
	.color-hex {
		font-family: monospace;
		color: var(--text-muted);
		font-size: 0.95rem;
	}
	.btn-create {
		width: 100%;
		padding: 14px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-lg);
		font-weight: bold;
		font-size: 1rem;
		cursor: pointer;
		transition: background 0.2s;
	}
	.btn-create:hover:not(:disabled) {
		background: var(--accent-hover);
	}
	.btn-create:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.error-msg {
		color: var(--danger);
		font-size: 0.9rem;
		margin-bottom: 12px;
		font-weight: 600;
	}
</style>
