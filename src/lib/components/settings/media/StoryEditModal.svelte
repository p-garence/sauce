<!--
  @component StoryEditModal
  @domain settings/media
  @description Modale d'édition des paramètres d'une story (visibilité, groupe ciblé, durée d'expiration, conservation en archive).
  @responsibilities
    - Permettre la modification de la visibilité et du groupe ciblé
    - Afficher l'état d'expiration restant
    - Modifier la durée d'expiration (prolongation, délai personnalisé, infinie)
    - Activer ou désactiver la conservation dans les archives après expiration
    - Enregistrer les modifications via l'API REST
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { formatBytes } from '#lib/utils/format.ts';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { UserMediaStoryItem } from '#lib/types/index.ts';
	import type { PostVisibility, UserGroup } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant StoryEditModal
	 */
	interface Props {
		/** Story à modifier */
		story: UserMediaStoryItem;
		/** Groupes de l'utilisateur pour le sélecteur de groupe */
		userGroups: UserGroup[];
		/** Callback de fermeture de la modale */
		onClose: () => void;
		/** Callback appelé lors de la sauvegarde réussie */
		onSaved: (
			storyId: string,
			updated: {
				visibility: PostVisibility;
				groupId: string | null;
				isArchived: boolean;
				expiresAt?: Date;
			}
		) => void;
	}

	let { story, userGroups, onClose, onSaved }: Props = $props();

	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);
	let editStoryVisComposite = $state(
		untrack(() =>
			story.visibility === 'group' && story.groupId
				? `group:${story.groupId}`
				: story.visibility || 'public'
		)
	);
	let editStoryIsArchived = $state(untrack(() => story.isArchived ?? true));
	let editStoryDuration = $state<'keep' | '24h' | '48h' | 'custom' | 'never'>('keep');
	let editStoryCustomHours = $state(24);
	let isSavingStory = $state(false);
	let storyEditError = $state('');

	function formatDate(d: Date | string): string {
		return formatFullDate(d);
	}

	function getStoryExpirationText(expiresAt: Date | string): string {
		const d = new Date(expiresAt);
		if (d.getFullYear() >= 3000) {
			return t('settings.media.storyModalNeverExpires');
		}
		const diffMs = d.getTime() - Date.now();
		if (diffMs <= 0) {
			return t('settings.media.storyModalExpired');
		}
		const hours = Math.round(diffMs / (1000 * 3600));
		if (hours <= 1) {
			const mins = Math.max(1, Math.round(diffMs / 60000));
			return mins < 60
				? t('settings.media.storyModalExpiresInMinutes', { count: mins })
				: t('settings.media.storyModalExpiresInOneHour');
		}
		return t('settings.media.storyModalExpiresInHours', { count: hours });
	}

	async function handleSaveStoryModal() {
		if (isSavingStory) return;

		let newVis: PostVisibility;
		let newGroupId: string | null = null;

		if (editStoryVisComposite.startsWith('group:')) {
			newVis = 'group';
			newGroupId = editStoryVisComposite.split(':')[1] || null;
		} else {
			newVis = editStoryVisComposite as PostVisibility;
		}

		isSavingStory = true;
		storyEditError = '';

		try {
			const res = await fetch(`/api/stories/${story.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					visibility: newVis,
					groupId: newGroupId,
					isArchived: editStoryIsArchived,
					duration: editStoryDuration,
					customHours: editStoryDuration === 'custom' ? editStoryCustomHours : undefined
				})
			});

			const data = await res.json();
			if (res.ok && data.success) {
				const updatedExpiresAt = data.story?.expiresAt ? new Date(data.story.expiresAt) : undefined;
				onSaved(story.id, {
					visibility: newVis,
					groupId: newGroupId,
					isArchived: editStoryIsArchived,
					expiresAt: updatedExpiresAt
				});
				onClose();
			} else {
				storyEditError = data.message || t('settings.media.storyModalErrorSave');
			}
		} catch (e) {
			console.error('Erreur mise à jour story:', e);
			storyEditError = t('settings.media.storyModalErrorNetwork');
		} finally {
			isSavingStory = false;
		}
	}
</script>

<div
	class="story-edit-backdrop"
	role="presentation"
	onclick={(e) => {
		if (e.target === e.currentTarget && !isSavingStory) {
			onClose();
		}
	}}
>
	<div class="story-edit-card" role="dialog" aria-modal="true" tabindex="-1">
		<header class="story-edit-header">
			<h3 class="story-edit-title">{t('settings.media.storyModalTitle')}</h3>
			<button
				type="button"
				class="btn-close-modal"
				onclick={onClose}
				disabled={isSavingStory}
				aria-label={t('settings.media.storyModalCloseAria')}
			>
				<Icon name="action.close" size={18} />
			</button>
		</header>

		<div class="story-edit-body">
			<div class="story-mini-summary">
				{#if story.mediaType === 'video'}
					<video src={story.mediaUrl} class="mini-thumb" preload="metadata" muted playsinline
					></video>
				{:else}
					<img
						src={story.mediaUrl}
						alt={t('settings.media.storyModalPreviewAlt')}
						class="mini-thumb"
					/>
				{/if}
				<div class="mini-summary-details">
					<span class="mini-summary-caption">
						{story.caption || t('settings.media.storyNoCaption')}
					</span>
					<span class="mini-summary-date">
						{t('settings.media.storyModalPublishedOn', {
							date: formatDate(story.createdAt),
							size: formatBytes(story.totalSizeBytes)
						})}
					</span>
				</div>
			</div>

			<div class="edit-field">
				<label for="modal-story-visibility" class="field-label">
					{t('settings.media.storyModalVisLabel')}
				</label>
				<select
					id="modal-story-visibility"
					class="field-select"
					bind:value={editStoryVisComposite}
					disabled={isSavingStory}
					onchange={(e: Event) => {
						if ((e.target as HTMLSelectElement).value === '__create_group__') {
							window.location.href = '/parametres?tab=groups';
						}
					}}
				>
					{#if isPublicInstance}
						<option value="public">{t('settings.media.storyModalVisPublic')}</option>
					{:else if story.visibility === 'public'}
						<option value="public" disabled>
							{t('settings.media.storyModalVisPublicRestricted')}
						</option>
					{/if}
					<option value="network">{t('settings.media.storyModalVisNetwork')}</option>
					<option value="followers">{t('settings.media.storyModalVisFollowers')}</option>
					<option value="private">{t('settings.media.storyModalVisPrivate')}</option>
					{#if userGroups.length > 0}
						<optgroup label={t('settings.media.storyModalGroupsOptgroup')}>
							{#each userGroups as group (group.id)}
								<option value="group:{group.id}">
									{t('settings.media.storyModalGroupOption', { name: group.name })}
								</option>
							{/each}
						</optgroup>
					{:else}
						<optgroup label={t('settings.media.storyModalGroupsOptgroup')}>
							<option value="__create_group__">
								{t('settings.media.storyModalNoGroupsOption')}
							</option>
						</optgroup>
					{/if}
				</select>
				<p class="field-help">
					{#if editStoryVisComposite.startsWith('group:')}
						{t('settings.media.storyModalHelpGroup')}
					{:else if editStoryVisComposite === 'public'}
						{t('settings.media.storyModalHelpPublic')}
					{:else if editStoryVisComposite === 'network'}
						{t('settings.media.storyModalHelpNetwork')}
					{:else if editStoryVisComposite === 'followers'}
						{t('settings.media.storyModalHelpFollowers')}
					{:else}
						{t('settings.media.storyModalHelpPrivate')}
					{/if}
				</p>
			</div>

			<div class="edit-field">
				<div class="expiration-status-box">
					<span class="expiration-status-label">
						{t('settings.media.storyModalExpirationState')}
					</span>
					<strong class="expiration-status-value">
						<Icon name="status.time" size={14} />
						{getStoryExpirationText(story.expiresAt)}
					</strong>
				</div>
			</div>

			<div class="edit-field">
				<label for="modal-story-duration" class="field-label">
					{t('settings.media.storyModalExpireInLabel')}
				</label>
				<select
					id="modal-story-duration"
					class="field-select"
					bind:value={editStoryDuration}
					disabled={isSavingStory}
				>
					<option value="keep">{t('settings.media.storyModalDurationKeep')}</option>
					<option value="24h">{t('settings.media.storyModalDuration24h')}</option>
					<option value="48h">{t('settings.media.storyModalDuration48h')}</option>
					<option value="custom">{t('settings.media.storyModalDurationCustom')}</option>
					<option value="never">{t('settings.media.storyModalDurationNever')}</option>
				</select>

				{#if editStoryDuration === 'custom'}
					<div class="custom-hours-row">
						<label for="modal-story-custom-hours" class="field-sublabel">
							{t('settings.media.storyModalCustomHoursLabel')}
						</label>
						<div class="custom-hours-inputs">
							<input
								id="modal-story-custom-hours"
								type="number"
								min="1"
								max="8760"
								bind:value={editStoryCustomHours}
								disabled={isSavingStory}
								class="custom-hours-field"
							/>
							<span class="custom-hours-hint">
								{t('settings.media.storyModalCustomDays', {
									count: Math.max(1, Math.round(editStoryCustomHours / 24))
								})}
							</span>
						</div>
					</div>
				{/if}
			</div>

			<div class="edit-field">
				<label class="edit-toggle-card">
					<input
						type="checkbox"
						class="edit-checkbox"
						bind:checked={editStoryIsArchived}
						disabled={isSavingStory}
					/>
					<div class="edit-toggle-text">
						<span class="edit-toggle-title">{t('settings.media.storyModalKeepArchivedTitle')}</span>
						<span class="edit-toggle-desc">
							{#if editStoryIsArchived}
								{t('settings.media.storyModalKeepArchivedDescOn')}
							{:else}
								{t('settings.media.storyModalKeepArchivedDescOff')}
							{/if}
						</span>
					</div>
				</label>
			</div>

			{#if storyEditError}
				<div class="edit-error-box">
					{storyEditError}
				</div>
			{/if}
		</div>

		<footer class="story-edit-footer">
			<button type="button" class="btn-modal-cancel" onclick={onClose} disabled={isSavingStory}>
				{t('settings.media.storyModalCancel')}
			</button>
			<button
				type="button"
				class="btn-modal-save"
				onclick={handleSaveStoryModal}
				disabled={isSavingStory}
			>
				{#if isSavingStory}
					{t('settings.media.storyModalSaving')}
				{:else}
					{t('settings.media.storyModalSave')}
				{/if}
			</button>
		</footer>
	</div>
</div>

<style>
	.story-edit-backdrop {
		position: fixed;
		inset: 0;
		background: var(--bg-backdrop);
		z-index: var(--z-modal);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		backdrop-filter: blur(4px);
	}

	.story-edit-card {
		background: var(--bg-surface);
		border-radius: 14px;
		max-width: 480px;
		width: 100%;
		box-shadow: var(--shadow-lg);
		overflow: hidden;
		animation: ui-modal-appear 0.18s ease-out;
		display: flex;
		flex-direction: column;
	}

	.story-edit-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 16px 20px;
		border-bottom: 1px solid var(--border-default);
	}

	.story-edit-title {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.btn-close-modal {
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-muted);
		padding: 4px;
		border-radius: var(--radius-sm);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.btn-close-modal:hover {
		color: var(--text-primary);
		background: var(--bg-subtle);
	}

	.story-edit-body {
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.story-mini-summary {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		background: var(--bg-page);
		border-radius: 10px;
		border: 1px solid var(--border-default);
	}

	.mini-thumb {
		width: 40px;
		height: 52px;
		border-radius: var(--radius-sm);
		object-fit: cover;
		background: #000;
		flex-shrink: 0;
	}

	.mini-summary-details {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.mini-summary-caption {
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text-heading);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.mini-summary-date {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.edit-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field-label {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.field-select {
		padding: 9px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		font-size: 0.9rem;
		color: var(--text-heading);
		outline: none;
		cursor: pointer;
	}

	.field-select:focus {
		border-color: var(--accent);
		box-shadow: var(--shadow-focus);
	}

	.field-help {
		margin: 0;
		font-size: 0.78rem;
		color: var(--text-muted);
		line-height: 1.35;
	}

	.expiration-status-box {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 9px 12px;
		background: var(--bg-page);
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
	}

	.expiration-status-label {
		font-size: 0.82rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.expiration-status-value {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.86rem;
		font-weight: 600;
		color: var(--accent-text);
	}

	.custom-hours-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 4px;
		padding: 8px 12px;
		background: var(--bg-subtle);
		border-radius: var(--radius-md);
	}

	.field-sublabel {
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--text-secondary);
	}

	.custom-hours-inputs {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.custom-hours-field {
		width: 70px;
		padding: 5px 8px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-heading);
		outline: none;
		background: var(--bg-surface);
	}

	.custom-hours-field:focus {
		border-color: var(--accent);
	}

	.custom-hours-hint {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.edit-toggle-card {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 12px;
		cursor: pointer;
		user-select: none;
	}

	.edit-toggle-card:hover {
		background: var(--bg-subtle);
	}

	.edit-checkbox {
		width: 18px;
		height: 18px;
		margin-top: 2px;
		accent-color: var(--accent);
		cursor: pointer;
		flex-shrink: 0;
	}

	.edit-toggle-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.edit-toggle-title {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-heading);
	}

	.edit-toggle-desc {
		font-size: 0.78rem;
		color: var(--text-muted);
		line-height: 1.35;
	}

	.edit-error-box {
		padding: 8px 12px;
		border-radius: var(--radius-sm);
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		color: var(--danger-text);
		font-size: 0.82rem;
	}

	.story-edit-footer {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
		padding: 14px 20px;
		border-top: 1px solid var(--border-default);
		background: var(--bg-page);
	}

	.btn-modal-cancel {
		padding: 8px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-secondary);
		font-size: 0.85rem;
		font-weight: 500;
		cursor: pointer;
	}

	.btn-modal-cancel:hover:not(:disabled) {
		background: var(--bg-subtle);
	}

	.btn-modal-save {
		padding: 8px 18px;
		border-radius: var(--radius-md);
		border: none;
		background: var(--accent);
		color: var(--text-on-accent);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s;
	}

	.btn-modal-save:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.btn-modal-save:disabled,
	.btn-modal-cancel:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
