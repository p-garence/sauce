<!--
  @component PrivacyRetroactiveCard
  @domain settings/privacy
  @description Carte permettant de modifier en masse la visibilité de tout l'historique de publications et stories.
  @responsibilities
    - Sélectionner la visibilité cible (public, réseau, abonnés, privé, groupe)
    - Choisir les types de contenus impactés (publications, stories)
    - Afficher une modale d'alerte et de confirmation explicite
    - Exécuter la mise à jour globale via l'action serveur SvelteKit
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsButton from '#lib/components/settings/ui/SettingsButton.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { t } from '#lib/i18n/index.ts';
	import type { UserGroup } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant PrivacyRetroactiveCard
	 */
	interface Props {
		/** Liste des groupes de l'utilisateur pour le sélecteur */
		userGroups?: UserGroup[];
	}

	let { userGroups = [] }: Props = $props();

	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);
	let selectedVisibility = $state<string>('followers');
	let updatePosts = $state(true);
	let updateStories = $state(true);
	let isConfirmModalOpen = $state(false);
	let isSubmittingBulk = $state(false);
	let bulkFormRef = $state<HTMLFormElement | undefined>();

	let selectedVisibilityLabel = $derived.by(() => {
		if (selectedVisibility === 'public') return t('settings.privacy.visibilityPublicLabel');
		if (selectedVisibility === 'network') return t('settings.privacy.visibilityNetwork');
		if (selectedVisibility === 'followers') return t('settings.privacy.visibilityFollowers');
		if (selectedVisibility === 'private') return t('settings.privacy.visibilityPrivate');
		if (selectedVisibility.startsWith('group:')) {
			const gId = selectedVisibility.split(':')[1];
			const grp = userGroups.find((g) => g.id === gId);
			return grp
				? t('settings.privacy.visibilityGroupPrefix', { name: grp.name })
				: t('settings.privacy.visibilityGroupFallback');
		}
		return selectedVisibility;
	});

	let selectedTargetsText = $derived.by(() => {
		if (updatePosts && updateStories) return t('settings.privacy.targetsBoth');
		if (updatePosts) return t('settings.privacy.targetsPostsOnly');
		if (updateStories) return t('settings.privacy.targetsStoriesOnly');
		return t('settings.privacy.targetsFallback');
	});
</script>

<SettingsCard title={t('settings.privacy.retroCardTitle')}>
	<div class="bulk-panel">
		<div class="bulk-field">
			<label for="bulk-visibility" class="field-label">
				<span class="label-icon"><Icon name="status.visibility" size={16} /></span>
				<span>{t('settings.privacy.retroTargetLabel')}</span>
			</label>
			<div class="select-container">
				<select
					id="bulk-visibility"
					class="bulk-select"
					bind:value={selectedVisibility}
					disabled={isSubmittingBulk}
					onchange={(e: Event) => {
						if ((e.target as HTMLSelectElement).value === '__create_group__') {
							window.location.href = '/parametres?tab=groups';
						}
					}}
				>
					{#if isPublicInstance}
						<option value="public">{t('settings.privacy.visibilityPublicOption')}</option>
					{/if}
					<option value="network">{t('settings.privacy.visibilityNetwork')}</option>
					<option value="followers">{t('settings.privacy.visibilityFollowers')}</option>
					<option value="private">{t('settings.privacy.visibilityPrivate')}</option>

					{#if userGroups.length > 0}
						<optgroup label={t('settings.privacy.myGroupsOptgroup')}>
							{#each userGroups as group (group.id)}
								<option value="group:{group.id}">
									{t('settings.privacy.visibilityGroupPrefix', { name: group.name })}
								</option>
							{/each}
						</optgroup>
					{:else}
						<optgroup label={t('settings.privacy.myGroupsOptgroup')}>
							<option value="__create_group__">
								{t('settings.privacy.noGroupsOption')}
							</option>
						</optgroup>
					{/if}
				</select>
			</div>
		</div>

		<div class="targets-container">
			<span class="targets-title">{t('settings.privacy.targetsTitle')}</span>
			<div class="targets-list">
				<label class="target-card">
					<input type="checkbox" bind:checked={updatePosts} disabled={isSubmittingBulk} />
					<span class="target-text">{t('settings.privacy.targetPosts')}</span>
				</label>
				<label class="target-card">
					<input type="checkbox" bind:checked={updateStories} disabled={isSubmittingBulk} />
					<span class="target-text">{t('settings.privacy.targetStories')}</span>
				</label>
			</div>
		</div>

		<div class="submit-row">
			<SettingsButton
				type="button"
				variant="danger"
				disabled={(!updatePosts && !updateStories) || isSubmittingBulk}
				onclick={() => (isConfirmModalOpen = true)}
			>
				{t('settings.privacy.retroSubmitButton')}
			</SettingsButton>
		</div>
	</div>
</SettingsCard>

<!-- Formulaire masqué soumis après confirmation -->
<form
	bind:this={bulkFormRef}
	method="POST"
	action="?/bulkUpdateVisibility"
	{@attach enhance(() => {
		isSubmittingBulk = true;
		return async ({ update }) => {
			isSubmittingBulk = false;
			isConfirmModalOpen = false;
			await update();
		};
	})}
>
	<input type="hidden" name="visibility" value={selectedVisibility} />
	<input type="hidden" name="updatePosts" value={String(updatePosts)} />
	<input type="hidden" name="updateStories" value={String(updateStories)} />
</form>

<!-- Modal de confirmation claire -->
<Modal
	isOpen={isConfirmModalOpen}
	title={t('settings.privacy.retroModalTitle')}
	onclose={() => (isConfirmModalOpen = false)}
>
	<div class="confirm-content">
		<div class="warning-alert">
			<div class="warning-icon-wrap">
				<Icon name="status.lock" size={22} />
			</div>
			<div class="warning-body">
				<strong>{t('settings.privacy.retroWarningTitle')}</strong>
				<p>{t('settings.privacy.retroWarningBody', { targets: selectedTargetsText })}</p>
			</div>
		</div>

		<div class="confirm-detail">
			<span class="detail-label">{t('settings.privacy.retroDetailLabel')}</span>
			<div class="detail-value">
				<Icon name="status.visibility" size={16} />
				<span>{selectedVisibilityLabel}</span>
			</div>
		</div>

		<p class="confirm-prompt">
			{t('settings.privacy.retroConfirmPromptPrefix')}
			<strong>{selectedTargetsText}</strong>
			{t('settings.privacy.retroConfirmPromptMiddle')}
			<em>"{selectedVisibilityLabel}"</em> ?
		</p>
	</div>

	{#snippet footer()}
		<div class="modal-footer-btns">
			<button
				type="button"
				class="btn-modal-back"
				onclick={() => (isConfirmModalOpen = false)}
				disabled={isSubmittingBulk}
			>
				{t('common.actions.cancel')}
			</button>
			<button
				type="button"
				class="btn-modal-execute"
				disabled={isSubmittingBulk}
				onclick={() => {
					bulkFormRef?.requestSubmit();
				}}
			>
				{isSubmittingBulk
					? t('settings.privacy.retroSubmitting')
					: t('settings.privacy.retroConfirmButton')}
			</button>
		</div>
	{/snippet}
</Modal>

<style>
	.bulk-panel {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.bulk-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.field-label {
		display: flex;
		align-items: center;
		gap: 6px;
		font-weight: 600;
		font-size: 0.95rem;
		color: var(--text-heading);
	}
	.label-icon {
		display: flex;
		align-items: center;
		color: var(--accent);
	}
	.select-container {
		position: relative;
	}
	.bulk-select {
		width: 100%;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		font-size: 0.95rem;
		color: var(--text-heading);
		cursor: pointer;
		outline: none;
		transition: border-color 0.15s ease;
	}
	.bulk-select:focus {
		border-color: var(--accent);
	}
	.targets-container {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.targets-title {
		font-weight: 600;
		font-size: 0.9rem;
		color: var(--text-secondary);
	}
	.targets-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.target-card {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 14px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		cursor: pointer;
		user-select: none;
	}
	.target-card:hover {
		background: var(--bg-subtle);
	}
	.target-card input[type='checkbox'] {
		width: 18px;
		height: 18px;
		cursor: pointer;
		accent-color: #0ea5e9;
	}
	.target-text {
		font-size: 0.9rem;
		color: var(--text-heading);
	}
	.submit-row {
		margin-top: 8px;
	}

	.confirm-content {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.warning-alert {
		display: flex;
		gap: 12px;
		background: var(--warning-soft);
		border: 1px solid #fef3c7;
		border-left: 4px solid var(--warning);
		padding: 12px 14px;
		border-radius: var(--radius-md);
	}
	.warning-icon-wrap {
		color: #f59e0b;
		display: flex;
		align-items: flex-start;
		margin-top: 2px;
	}
	.warning-body strong {
		display: block;
		font-size: 0.95rem;
		color: var(--warning-text);
		margin-bottom: 2px;
	}
	.warning-body p {
		margin: 0;
		font-size: 0.85rem;
		color: var(--warning-text);
		line-height: 1.4;
	}
	.confirm-detail {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.detail-label {
		font-size: 0.8rem;
		color: var(--text-muted);
		font-weight: 500;
	}
	.detail-value {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 1rem;
		font-weight: 700;
		color: var(--accent);
	}
	.confirm-prompt {
		font-size: 0.95rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.5;
	}
	.modal-footer-btns {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
		width: 100%;
	}
	.btn-modal-back {
		padding: 8px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-secondary);
		font-weight: 600;
		font-size: 0.9rem;
		cursor: pointer;
	}
	.btn-modal-back:hover:not(:disabled) {
		background: var(--bg-page);
	}
	.btn-modal-execute {
		padding: 8px 16px;
		border-radius: var(--radius-md);
		border: none;
		background: var(--danger-hover);
		color: var(--text-on-accent);
		font-weight: 600;
		font-size: 0.9rem;
		cursor: pointer;
	}
	.btn-modal-execute:hover:not(:disabled) {
		background: var(--danger-hover);
	}
	.btn-modal-execute:disabled,
	.btn-modal-back:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
