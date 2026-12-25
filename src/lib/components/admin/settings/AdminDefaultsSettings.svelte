<!--
  @component AdminDefaultsSettings
  @domain admin
  @description Configuration des contenus et préférences créés par défaut lors de l'inscription des utilisateurs (groupes initiaux, flux initiaux, clés d'invitations).
  @responsibilities
    - Définir la liste des groupes intimes créés à l'onboarding pour chaque membre.
    - Définir la liste des flux créés automatiquement à l'inscription (le 1er étant le flux d'accueil actif).
    - Définir le quota initial de clés d'invitation attribuées par compte.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type {
		InstanceContentDefaults,
		DefaultGroupConfig,
		DefaultFeedConfig,
		FeedSource,
		FeedSortMode,
		FeedTimeWindow
	} from '#lib/types/index.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Paramètres par défaut actuels de l'instance */
		contentDefaults: InstanceContentDefaults;
	}

	let { contentDefaults }: Props = $props();
	let isSaving = $state(false);

	// svelte-ignore state_referenced_locally
	let maxInvites = $state(contentDefaults.defaultMaxInvites || 10);

	// svelte-ignore state_referenced_locally
	let groups = $state<DefaultGroupConfig[]>(
		contentDefaults.defaultGroups && contentDefaults.defaultGroups.length > 0
			? JSON.parse(JSON.stringify(contentDefaults.defaultGroups))
			: [
					{
						name: contentDefaults.defaultGroupName || 'Amis proches',
						color: contentDefaults.defaultGroupColor || '#10b981'
					}
				]
	);

	// svelte-ignore state_referenced_locally
	let feeds = $state<DefaultFeedConfig[]>(
		contentDefaults.defaultFeeds && contentDefaults.defaultFeeds.length > 0
			? JSON.parse(JSON.stringify(contentDefaults.defaultFeeds))
			: [
					{
						name: (contentDefaults.defaultFeedConfig as { name?: string })?.name || 'Chronologique',
						source:
							(contentDefaults.defaultFeedConfig as { source?: FeedSource })?.source || 'public',
						sortMode:
							(contentDefaults.defaultFeedConfig as { sortMode?: FeedSortMode })?.sortMode ||
							'chrono',
						timeWindow:
							(contentDefaults.defaultFeedConfig as { timeWindow?: FeedTimeWindow })?.timeWindow ||
							'7d'
					}
				]
	);

	$effect(() => {
		maxInvites = contentDefaults.defaultMaxInvites || 10;
		if (contentDefaults.defaultGroups && contentDefaults.defaultGroups.length > 0) {
			groups = JSON.parse(JSON.stringify(contentDefaults.defaultGroups));
		}
		if (contentDefaults.defaultFeeds && contentDefaults.defaultFeeds.length > 0) {
			feeds = JSON.parse(JSON.stringify(contentDefaults.defaultFeeds));
		}
	});

	// Formulaire d'ajout rapide de groupe
	let newGroupName = $state('');
	let newGroupColor = $state('#3b82f6');

	function addGroup() {
		const trimmed = newGroupName.trim();
		if (!trimmed) return;
		groups = [...groups, { name: trimmed, color: newGroupColor }];
		newGroupName = '';
		newGroupColor = '#3b82f6';
	}

	function removeGroup(index: number) {
		if (groups.length <= 1) return;
		groups = groups.filter((_, i) => i !== index);
	}

	// Formulaire d'ajout rapide de flux
	let newFeedName = $state('');
	let newFeedSource = $state<FeedSource>('public');
	let newFeedSortMode = $state<FeedSortMode>('chrono');
	let newFeedTimeWindow = $state<FeedTimeWindow>('7d');

	function addFeed() {
		const trimmed = newFeedName.trim();
		if (!trimmed) return;
		feeds = [
			...feeds,
			{
				name: trimmed,
				source: newFeedSource,
				sortMode: newFeedSortMode,
				timeWindow: newFeedTimeWindow
			}
		];
		newFeedName = '';
		newFeedSource = 'public';
		newFeedSortMode = 'chrono';
		newFeedTimeWindow = '7d';
	}

	function removeFeed(index: number) {
		if (feeds.length <= 1) return;
		feeds = feeds.filter((_, i) => i !== index);
	}

	function getSourceLabel(source: string) {
		switch (source) {
			case 'following':
				return t('admin.defaults.sourceFollowing');
			case 'blend':
				return t('admin.defaults.sourceBlend');
			default:
				return t('admin.defaults.sourcePublic');
		}
	}

	function getSortLabel(sort: string) {
		switch (sort) {
			case 'trending':
				return t('admin.defaults.sortTrending');
			case 'discussed':
				return t('admin.defaults.sortDiscussed');
			case 'oldest':
				return t('admin.defaults.sortOldest');
			case 'random':
				return t('admin.defaults.sortRandom');
			default:
				return t('admin.defaults.sortChrono');
		}
	}
</script>

<div class="settings-card">
	<div class="card-header">
		<h2 class="card-title">{t('admin.defaults.cardTitle')}</h2>
		<p class="card-description">
			{t('admin.defaults.cardDesc')}
		</p>
	</div>

	<form
		method="POST"
		action="?/saveDefaults"
		{@attach enhance(() => {
			isSaving = true;
			return async ({ update }) => {
				await update({ reset: false });
				isSaving = false;
			};
		})}
		class="settings-form"
	>
		<input type="hidden" name="groupsJson" value={JSON.stringify(groups)} />
		<input type="hidden" name="feedsJson" value={JSON.stringify(feeds)} />

		<div class="form-grid">
			<div class="form-group">
				<label for="defaultMaxInvites" class="form-label">
					{t('admin.defaults.maxInvitesLabel')}
				</label>
				<input
					type="number"
					id="defaultMaxInvites"
					name="defaultMaxInvites"
					class="form-input"
					min="0"
					max="500"
					bind:value={maxInvites}
					required
				/>
				<span class="field-hint">
					{t('admin.defaults.maxInvitesHint')}
				</span>
			</div>
		</div>

		<div class="sub-section">
			<h3 class="sub-section-title">{t('admin.defaults.groupsTitle')}</h3>
			<p class="sub-section-desc">
				{t('admin.defaults.groupsDesc')}
			</p>

			<div class="items-list">
				{#each groups as group, index (group.name + index)}
					<div class="item-row">
						<div class="item-preview">
							<span class="color-badge" style="background-color: {group.color};"></span>
							<span class="item-name">{group.name}</span>
							<span class="color-code">{group.color}</span>
						</div>
						<div class="item-actions">
							{#if groups.length > 1}
								<button
									type="button"
									class="btn-delete"
									onclick={() => removeGroup(index)}
									title={t('admin.defaults.deleteGroupTitle')}
								>
									{t('admin.defaults.deleteButton')}
								</button>
							{/if}
						</div>
					</div>
				{/each}
			</div>

			<div class="add-box">
				<h4 class="add-box-title">{t('admin.defaults.addGroupTitle')}</h4>
				<div class="add-row">
					<input
						type="text"
						class="form-input"
						placeholder={t('admin.defaults.addGroupPlaceholder')}
						bind:value={newGroupName}
					/>
					<input type="color" class="color-input" bind:value={newGroupColor} />
					<button
						type="button"
						class="btn-secondary"
						onclick={addGroup}
						disabled={!newGroupName.trim()}
					>
						{t('admin.defaults.addButton')}
					</button>
				</div>
			</div>
		</div>

		<div class="sub-section">
			<h3 class="sub-section-title">{t('admin.defaults.feedsTitle')}</h3>
			<p class="sub-section-desc">
				{t('admin.defaults.feedsDesc')}
			</p>

			<div class="items-list">
				{#each feeds as feed, index (feed.name + index)}
					<div class="item-row">
						<div class="item-preview">
							{#if index === 0}
								<span class="active-badge">{t('admin.defaults.activeByDefault')}</span>
							{/if}
							<strong class="item-name">{feed.name}</strong>
							<span class="feed-meta">
								{t('admin.defaults.feedMeta', {
									source: getSourceLabel(feed.source),
									sort: getSortLabel(feed.sortMode),
									window: feed.timeWindow
								})}
							</span>
						</div>
						<div class="item-actions">
							{#if feeds.length > 1}
								<button
									type="button"
									class="btn-delete"
									onclick={() => removeFeed(index)}
									title={t('admin.defaults.deleteFeedTitle')}
								>
									{t('admin.defaults.deleteButton')}
								</button>
							{/if}
						</div>
					</div>
				{/each}
			</div>

			<div class="add-box">
				<h4 class="add-box-title">{t('admin.defaults.addFeedTitle')}</h4>
				<div class="add-feed-grid">
					<div class="form-group">
						<label for="newFeedNameInput" class="form-label-sm">
							{t('admin.defaults.feedNameLabel')}
						</label>
						<input
							type="text"
							id="newFeedNameInput"
							class="form-input"
							placeholder={t('admin.defaults.feedNamePlaceholder')}
							bind:value={newFeedName}
						/>
					</div>

					<div class="form-group">
						<label for="newFeedSourceInput" class="form-label-sm">
							{t('admin.defaults.feedSourceLabel')}
						</label>
						<select id="newFeedSourceInput" class="form-select" bind:value={newFeedSource}>
							<option value="public">{t('admin.defaults.sourcePublicOpt')}</option>
							<option value="following">{t('admin.defaults.sourceFollowingOpt')}</option>
							<option value="blend">{t('admin.defaults.sourceBlendOpt')}</option>
						</select>
					</div>

					<div class="form-group">
						<label for="newFeedSortInput" class="form-label-sm">
							{t('admin.defaults.feedSortLabel')}
						</label>
						<select id="newFeedSortInput" class="form-select" bind:value={newFeedSortMode}>
							<option value="chrono">{t('admin.defaults.sortChrono')}</option>
							<option value="trending">{t('admin.defaults.sortTrending')}</option>
							<option value="discussed">{t('admin.defaults.sortDiscussed')}</option>
							<option value="oldest">{t('admin.defaults.sortOldest')}</option>
							<option value="random">{t('admin.defaults.sortRandom')}</option>
						</select>
					</div>

					<div class="form-group">
						<label for="newFeedTimeInput" class="form-label-sm">
							{t('admin.defaults.feedWindowLabel')}
						</label>
						<select id="newFeedTimeInput" class="form-select" bind:value={newFeedTimeWindow}>
							<option value="24h">{t('admin.defaults.window24h')}</option>
							<option value="7d">{t('admin.defaults.window7d')}</option>
							<option value="30d">{t('admin.defaults.window30d')}</option>
							<option value="all">{t('admin.defaults.windowAll')}</option>
						</select>
					</div>
				</div>

				<div class="add-box-actions">
					<button
						type="button"
						class="btn-secondary"
						onclick={addFeed}
						disabled={!newFeedName.trim()}
					>
						{t('admin.defaults.addFeedButton')}
					</button>
				</div>
			</div>
		</div>

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving}>
				{isSaving ? t('admin.defaults.saving') : t('admin.defaults.saveButton')}
			</button>
		</div>
	</form>
</div>

<style>
	.form-label-sm {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.items-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.item-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		gap: 12px;
	}

	.item-preview {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.color-badge {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.item-name {
		font-size: 0.92rem;
		color: var(--text-primary);
	}

	.color-code {
		font-size: 0.8rem;
		color: var(--text-muted);
		font-family: monospace;
	}

	.active-badge {
		padding: 2px 8px;
		background: var(--accent-soft);
		color: var(--accent-text);
		font-size: 0.76rem;
		font-weight: 600;
		border-radius: var(--radius-xs);
	}

	.feed-meta {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.item-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.btn-delete {
		padding: 4px 10px;
		background: none;
		border: 1px solid var(--danger-border);
		color: var(--danger-hover);
		font-size: 0.8rem;
		font-weight: 500;
		border-radius: var(--radius-xs);
		cursor: pointer;
	}

	.btn-delete:hover {
		background: var(--danger-soft);
	}

	.add-box {
		padding: 14px;
		background: var(--bg-surface);
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius-md);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.add-box-title {
		margin: 0;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.add-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.add-feed-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 12px;
	}

	.color-input {
		width: 44px;
		height: 38px;
		padding: 2px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		cursor: pointer;
		background: var(--bg-surface);
	}

	.add-box-actions {
		display: flex;
		justify-content: flex-end;
	}
</style>
