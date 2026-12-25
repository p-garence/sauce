<!--
  @component StorySettingsDrawer
  @domain stories
  @description Tiroir modal permettant à l'auteur de modifier la visibilité (publique, abonnés, privé, groupe), le délai d'expiration et la conservation en archives d'une story.
  @responsibilities
    - Sélectionner la portée de visibilité et les groupes associés
    - Afficher l'état d'expiration restant en temps réel
    - Configurer la durée avant expiration (24h, 48h, personnalisé, jamais)
    - Basculer l'archivage automatique après expiration
    - Valider et soumettre les modifications
-->
<script lang="ts">
	import { page } from '$app/state';
	import type { StoryItem, PostVisibility, UserGroup } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		isOpen: boolean;
		currentStory: StoryItem;
		availableGroups?: UserGroup[];
		isSaving?: boolean;
		errorMessage?: string;
		onClose: () => void;
		onSave: (settings: {
			visibility: PostVisibility;
			groupId: string | null;
			isArchived: boolean;
			duration: 'keep' | '24h' | '48h' | 'custom' | 'never';
			customHours?: number;
		}) => void;
	}

	let {
		isOpen = false,
		currentStory,
		availableGroups = [],
		isSaving = false,
		errorMessage = '',
		onClose,
		onSave
	}: Props = $props();

	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);
	let editVisibilityComposite = $state('public');
	let editIsArchived = $state(true);
	let editDuration = $state<'keep' | '24h' | '48h' | 'custom' | 'never'>('keep');
	let editCustomHours = $state(24);

	$effect(() => {
		if (isOpen && currentStory) {
			if (currentStory.visibility === 'group' && currentStory.groupId) {
				editVisibilityComposite = `group:${currentStory.groupId}`;
			} else {
				editVisibilityComposite = currentStory.visibility || 'public';
			}
			editIsArchived = currentStory.isArchived ?? true;
			editDuration = 'keep';
			editCustomHours = 24;
		}
	});

	function getStoryExpirationText(expiresAt: Date | string): string {
		const d = new Date(expiresAt);
		if (d.getFullYear() >= 3000) {
			return t('publish.stories.doesNotExpire');
		}
		const diffMs = d.getTime() - Date.now();
		if (diffMs <= 0) {
			return t('publish.stories.expired');
		}
		const hours = Math.round(diffMs / (1000 * 3600));
		if (hours <= 1) {
			const mins = Math.max(1, Math.round(diffMs / 60000));
			return mins < 60
				? t('publish.stories.expiresInMinutes', { count: mins })
				: t('publish.stories.expiresInOneHour');
		}
		return t('publish.stories.expiresInHours', { count: hours });
	}

	function handleSave() {
		let newVis: PostVisibility;
		let newGroupId: string | null = null;

		if (editVisibilityComposite.startsWith('group:')) {
			newVis = 'group';
			newGroupId = editVisibilityComposite.split(':')[1] || null;
		} else {
			newVis = editVisibilityComposite as PostVisibility;
		}

		onSave({
			visibility: newVis,
			groupId: newGroupId,
			isArchived: editIsArchived,
			duration: editDuration,
			customHours: editDuration === 'custom' ? editCustomHours : undefined
		});
	}
</script>

{#if isOpen && currentStory}
	<div
		class="settings-drawer-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isSaving) {
				e.stopPropagation();
				onClose();
			}
		}}
	>
		<div class="settings-drawer" role="dialog" aria-modal="true" tabindex="-1">
			<header class="drawer-header">
				<h3 class="drawer-title">
					<Icon name="action.edit" size={16} />
					{t('publish.stories.settingsTitle')}
				</h3>
				<button
					type="button"
					class="btn-close-drawer"
					onclick={onClose}
					disabled={isSaving}
					aria-label={t('common.actions.close')}
				>
					<Icon name="action.close" size={18} color="currentColor" />
				</button>
			</header>

			<div class="drawer-form">
				<div class="form-field">
					<label for="story-viewer-visibility" class="form-label">
						<Icon name="status.visibility" size={16} />
						{t('publish.page.visibilityLabel')}
					</label>
					<select
						id="story-viewer-visibility"
						class="drawer-select"
						bind:value={editVisibilityComposite}
						disabled={isSaving}
						onchange={(e: Event) => {
							if ((e.target as HTMLSelectElement).value === '__create_group__') {
								window.location.href = '/parametres?tab=groups';
							}
						}}
					>
						{#if isPublicInstance}
							<option value="public">{t('publish.stories.visibilityPublic')}</option>
						{:else if currentStory.visibility === 'public'}
							<option value="public" disabled>
								{t('publish.stories.visibilityPublicRestricted')}
							</option>
						{/if}
						<option value="network">{t('publish.stories.visibilityNetwork')}</option>
						<option value="followers">{t('publish.stories.visibilityFollowers')}</option>
						<option value="private">{t('publish.stories.visibilityPrivate')}</option>
						{#if availableGroups.length > 0}
							<optgroup label={t('publish.stories.visibilityGroupsOptgroup')}>
								{#each availableGroups as group (group.id)}
									<option value="group:{group.id}">
										{t('publish.stories.visibilityGroupOption', { name: group.name })}
									</option>
								{/each}
							</optgroup>
						{:else}
							<optgroup label={t('publish.stories.visibilityGroupsOptgroup')}>
								<option value="__create_group__">
									{t('publish.stories.visibilityNoGroupsOption')}
								</option>
							</optgroup>
						{/if}
					</select>
					<p class="form-help">
						{#if editVisibilityComposite.startsWith('group:')}
							{t('publish.stories.visibilityHelpGroup')}
						{:else if editVisibilityComposite === 'public'}
							{t('publish.stories.visibilityHelpPublic')}
						{:else if editVisibilityComposite === 'network'}
							{t('publish.stories.visibilityHelpNetwork')}
						{:else if editVisibilityComposite === 'followers'}
							{t('publish.stories.visibilityHelpFollowers')}
						{:else}
							{t('publish.stories.visibilityHelpPrivate')}
						{/if}
					</p>
				</div>

				<div class="form-field">
					<div class="drawer-expiration-box">
						<span class="drawer-expiration-label">
							{t('publish.stories.expirationStatusLabel')}
						</span>
						<strong class="drawer-expiration-value">
							<Icon name="status.time" size={14} color="var(--accent-text)" />
							{getStoryExpirationText(currentStory.expiresAt)}
						</strong>
					</div>
				</div>

				<div class="form-field">
					<label for="story-viewer-duration" class="form-label">
						<Icon name="status.time" size={16} />
						{t('publish.stories.expireInLabel')}
					</label>
					<select
						id="story-viewer-duration"
						class="drawer-select"
						bind:value={editDuration}
						disabled={isSaving}
					>
						<option value="keep">{t('publish.stories.durationKeep')}</option>
						<option value="24h">{t('publish.stories.duration24h')}</option>
						<option value="48h">{t('publish.stories.duration48h')}</option>
						<option value="custom">{t('publish.stories.durationCustomHours')}</option>
						<option value="never">{t('publish.stories.doesNotExpire')}</option>
					</select>

					{#if editDuration === 'custom'}
						<div class="drawer-custom-hours">
							<label for="drawer_custom_hours_input" class="custom-hours-label">
								{t('publish.stories.durationHoursLabel')}
							</label>
							<div class="custom-hours-row">
								<input
									id="drawer_custom_hours_input"
									type="number"
									min="1"
									max="8760"
									bind:value={editCustomHours}
									disabled={isSaving}
									class="drawer-custom-hours-input"
								/>
								<span class="custom-hours-hint">
									({t('publish.stories.daysCount', {
										count: Math.max(1, Math.round(editCustomHours / 24))
									})})
								</span>
							</div>
						</div>
					{/if}
				</div>

				<div class="form-field">
					<label class="archive-toggle-card">
						<input
							type="checkbox"
							class="archive-checkbox"
							bind:checked={editIsArchived}
							disabled={isSaving}
						/>
						<div class="archive-toggle-content">
							<span class="archive-toggle-title">{t('publish.stories.keepInArchiveTitle')}</span>
							<span class="archive-toggle-desc">
								{#if editIsArchived}
									{t('publish.stories.keepInArchiveDescOn')}
								{:else}
									{t('publish.stories.keepInArchiveDescOff')}
								{/if}
							</span>
						</div>
					</label>
				</div>

				{#if errorMessage}
					<div class="drawer-error-box">
						{errorMessage}
					</div>
				{/if}

				<div class="drawer-actions-row">
					<button type="button" class="btn-drawer-cancel" onclick={onClose} disabled={isSaving}>
						{t('common.actions.cancel')}
					</button>
					<button type="button" class="btn-drawer-save" onclick={handleSave} disabled={isSaving}>
						{#if isSaving}
							{t('publish.stories.saving')}
						{:else}
							{t('publish.edit.save')}
						{/if}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.settings-drawer-backdrop {
		position: absolute;
		inset: 0;
		background: var(--bg-backdrop);
		z-index: 60;
		display: flex;
		align-items: flex-end;
		backdrop-filter: blur(6px);
	}

	.settings-drawer {
		background: var(--bg-surface);
		color: var(--text-primary);
		width: 100%;
		border-radius: 20px 20px 0 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		animation: ui-drawer-slide-up 0.22s ease-out;
		border-top: 1px solid var(--border-default);
		box-shadow: var(--shadow-lg);
	}

	.drawer-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border-default);
	}

	.drawer-title {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.btn-close-drawer {
		background: none;
		border: none;
		color: var(--text-muted);
		font-size: 1.1rem;
		cursor: pointer;
		padding: 4px;
		border-radius: var(--radius-sm);
	}

	.drawer-form {
		padding: 16px 18px 24px;
		display: flex;
		flex-direction: column;
		gap: 18px;
		overflow-y: auto;
		max-height: 70vh;
	}

	.form-field {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.form-label {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-heading);
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.drawer-select {
		width: 100%;
		padding: 10px 14px;
		border-radius: 10px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		color: var(--text-primary);
		font-size: 0.92rem;
		outline: none;
		cursor: pointer;
	}

	.drawer-select:focus {
		border-color: var(--accent);
	}

	.drawer-select option,
	.drawer-select optgroup {
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.form-help {
		margin: 0;
		font-size: 0.78rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.drawer-expiration-box {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		background: var(--bg-subtle);
		border-radius: 10px;
		border: 1px solid var(--border-default);
	}

	.drawer-expiration-label {
		font-size: 0.82rem;
		color: var(--text-secondary);
		font-weight: 500;
	}

	.drawer-expiration-value {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--accent-text);
	}

	.drawer-custom-hours {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 4px;
		padding: 8px 12px;
		background: var(--bg-subtle);
		border-radius: var(--radius-md);
	}

	.custom-hours-label {
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--text-secondary);
	}

	.drawer-custom-hours-input {
		width: 70px;
		padding: 6px 8px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-primary);
		font-size: 0.88rem;
		font-weight: 600;
		outline: none;
	}

	.drawer-custom-hours-input:focus {
		border-color: var(--accent);
	}

	.custom-hours-hint {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.archive-toggle-card {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		padding: 12px 14px;
		border-radius: var(--radius-lg);
		cursor: pointer;
		user-select: none;
	}

	.archive-toggle-card:hover {
		background: var(--bg-hover);
	}

	.archive-checkbox {
		width: 18px;
		height: 18px;
		margin-top: 2px;
		accent-color: var(--accent);
		cursor: pointer;
		flex-shrink: 0;
	}

	.archive-toggle-content {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.archive-toggle-title {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.archive-toggle-desc {
		font-size: 0.78rem;
		color: var(--text-muted);
		line-height: 1.35;
	}

	.drawer-actions-row {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
		margin-top: 6px;
	}

	.btn-drawer-cancel {
		padding: 9px 16px;
		border-radius: 10px;
		border: 1px solid var(--border-strong);
		background: transparent;
		color: var(--text-secondary);
		font-size: 0.88rem;
		font-weight: 500;
		cursor: pointer;
		transition: background 0.15s;
	}

	.btn-drawer-cancel:hover:not(:disabled) {
		background: var(--bg-subtle);
	}

	.btn-drawer-save {
		padding: 9px 20px;
		border-radius: 10px;
		border: none;
		background: var(--accent);
		color: var(--text-on-accent);
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.15s,
			opacity 0.15s;
	}

	.btn-drawer-save:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.btn-drawer-save:disabled,
	.btn-drawer-cancel:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.drawer-error-box {
		padding: 8px 12px;
		border-radius: var(--radius-md);
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		color: var(--danger-text);
		font-size: 0.82rem;
	}
</style>
