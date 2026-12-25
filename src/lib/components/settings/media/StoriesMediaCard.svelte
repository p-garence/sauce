<!--
  @component StoriesMediaCard
  @domain settings/media
  @description Carte de gestion des stories avec filtrage (actives/archivées), prévisualisation et actions rapides.
  @responsibilities
    - Filtrer les stories par statut (toutes, actives, archivées)
    - Trier par date de création ou poids en octets
    - Prévisualiser les miniatures (photo ou vidéo) et lancer le lecteur immersif
    - Proposer les boutons d'édition (visibilité/archivage) et de suppression
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { formatBytes } from '#lib/utils/format.ts';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { UserMediaStoryItem } from '#lib/types/index.ts';
	import type { UserGroup } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant StoriesMediaCard
	 */
	interface Props {
		/** Liste des stories de l'utilisateur (avec éventuelles surcharges) */
		stories: UserMediaStoryItem[];
		/** Groupes de l'utilisateur pour le libellé des groupes cibles */
		userGroups: UserGroup[];
		/** Identifiant de la story en cours de suppression */
		deletingStoryId: string | null;
		/** Callback déclenché pour supprimer une story */
		onDeleteStory: (storyId: string) => Promise<void> | void;
		/** Callback pour ouvrir la modale d'édition des métadonnées d'une story */
		onOpenEditStory: (story: UserMediaStoryItem) => void;
		/** Callback pour lancer le lecteur immersif de story à un index donné */
		onOpenStoryViewer: (index: number) => void;
	}

	let {
		stories,
		userGroups,
		deletingStoryId,
		onDeleteStory,
		onOpenEditStory,
		onOpenStoryViewer
	}: Props = $props();

	let storyFilter = $state<'all' | 'archived' | 'active'>('all');
	let storySortBy = $state<'date_desc' | 'date_asc' | 'size_desc' | 'size_asc'>('date_desc');
	let storiesLimit = $state(4);

	function formatDate(d: Date | string): string {
		return formatFullDate(d);
	}

	function getGroupName(groupId: string | null): string {
		if (!groupId) return t('settings.media.groupFallback');
		const grp = userGroups.find((g) => g.id === groupId);
		return grp ? grp.name : t('settings.media.groupFallback');
	}

	const filteredStories = $derived.by(() => {
		let list = [...stories];
		if (storyFilter === 'archived') {
			list = list.filter((s) => s.isExpired && s.isArchived);
		} else if (storyFilter === 'active') {
			list = list.filter((s) => !s.isExpired);
		}

		if (storySortBy === 'size_desc') {
			return list.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes);
		} else if (storySortBy === 'size_asc') {
			return list.sort((a, b) => a.totalSizeBytes - b.totalSizeBytes);
		} else if (storySortBy === 'date_desc') {
			return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
		} else if (storySortBy === 'date_asc') {
			return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
		}
		return list;
	});

	const visibleStories = $derived(filteredStories.slice(0, storiesLimit));
</script>

<SettingsCard
	title={t('settings.media.storiesTitle')}
	description={t('settings.media.storiesDesc')}
>
	<div class="posts-controls">
		<div class="stories-tabs">
			<button
				type="button"
				class={['filter-chip', { active: storyFilter === 'all' }]}
				onclick={() => (storyFilter = 'all')}
			>
				{t('settings.media.storiesTabAll', { count: stories.length })}
			</button>
			<button
				type="button"
				class={['filter-chip', { active: storyFilter === 'archived' }]}
				onclick={() => (storyFilter = 'archived')}
			>
				{t('settings.media.storiesTabArchived', {
					count: stories.filter((s) => s.isExpired && s.isArchived).length
				})}
			</button>
			<button
				type="button"
				class={['filter-chip', { active: storyFilter === 'active' }]}
				onclick={() => (storyFilter = 'active')}
			>
				{t('settings.media.storiesTabActive', {
					count: stories.filter((s) => !s.isExpired).length
				})}
			</button>
		</div>

		<div class="sort-selector">
			<label for="story-sort">{t('settings.media.sortByLabel')}</label>
			<select id="story-sort" bind:value={storySortBy}>
				<option value="date_desc">{t('settings.media.sortDateDesc')}</option>
				<option value="date_asc">{t('settings.media.sortDateAsc')}</option>
				<option value="size_desc">{t('settings.media.sortSizeDesc')}</option>
				<option value="size_asc">{t('settings.media.sortSizeAsc')}</option>
			</select>
		</div>
	</div>

	{#if filteredStories.length === 0}
		<div class="empty-state">
			<p>{t('settings.media.storiesEmpty')}</p>
		</div>
	{:else}
		<div class="media-stories-list">
			{#each visibleStories as story, index (story.id)}
				<div class="media-story-item">
					<!-- Aperçu miniature (format story compact) -->
					<div
						class="story-preview"
						onclick={() => onOpenStoryViewer(index)}
						role="button"
						tabindex="0"
						onkeydown={(e) => e.key === 'Enter' && onOpenStoryViewer(index)}
						title={t('settings.media.viewStoryTitle')}
					>
						{#if story.mediaType === 'video'}
							<video
								src={story.mediaUrl}
								class="story-thumb-img"
								preload="metadata"
								muted
								playsinline
							></video>
							<span class="story-type-badge">▶</span>
						{:else}
							<img
								src={story.mediaUrl}
								alt={t('settings.media.storyPreviewAlt')}
								class="story-thumb-img"
								loading="lazy"
							/>
						{/if}
					</div>

					<!-- Détails -->
					<div class="story-details">
						<p class="story-caption">
							{#if story.caption}
								{story.caption.length > 90 ? story.caption.slice(0, 90) + '...' : story.caption}
							{:else}
								<em class="no-text">{t('settings.media.storyNoCaption')}</em>
							{/if}
						</p>

						<div class="story-meta">
							<span class="meta-date">{formatDate(story.createdAt)}</span>
							<span class="meta-dot">•</span>
							<span class="meta-size">{formatBytes(story.totalSizeBytes)}</span>
							<span class="meta-dot">•</span>

							{#if !story.isExpired}
								<span class="status-chip active-chip">{t('settings.media.storyStatusActive')}</span>
							{:else if story.isArchived}
								<span class="status-chip archived-chip">
									{t('settings.media.storyStatusArchived')}
								</span>
							{:else}
								<span class="status-chip expired-chip">
									{t('settings.media.storyStatusExpired')}
								</span>
							{/if}

							<span class="visibility-chip">
								{#if story.visibility === 'public'}
									{t('settings.media.visPublic')}
								{:else if story.visibility === 'network'}
									<Icon name="status.users" size={12} /> {t('settings.media.visInstance')}
								{:else if story.visibility === 'followers'}
									<Icon name="status.users" size={12} /> {t('settings.media.visFollowers')}
								{:else if story.visibility === 'private'}
									<Icon name="status.lock" size={12} /> {t('settings.media.visPrivate')}
								{:else if story.visibility === 'group'}
									<Icon name="status.tag" size={12} /> {getGroupName(story.groupId)}
								{/if}
							</span>

							{#if !story.isExpired}
								<span class="retention-chip" title={t('settings.media.retentionTitle')}>
									{story.isArchived
										? t('settings.media.retentionArchived')
										: t('settings.media.retentionNotArchived')}
								</span>
							{/if}
						</div>
					</div>

					<!-- Actions -->
					<div class="story-actions">
						<button
							type="button"
							class="btn-action btn-edit"
							onclick={() => onOpenEditStory(story)}
							title={t('settings.media.editStoryTitle')}
						>
							{t('settings.media.editButton')}
						</button>

						<button
							type="button"
							class="btn-action btn-view"
							onclick={() => onOpenStoryViewer(index)}
							title={t('settings.media.viewStoryTitle')}
						>
							{t('settings.media.viewButton')}
						</button>

						<button
							type="button"
							class="btn-action btn-delete"
							disabled={deletingStoryId === story.id}
							onclick={() => onDeleteStory(story.id)}
							title={t('settings.media.deletePermanentTitle')}
						>
							{#if deletingStoryId === story.id}
								...
							{:else}
								{t('settings.media.deleteButton')}
							{/if}
						</button>
					</div>
				</div>
			{/each}
		</div>

		{#if filteredStories.length > storiesLimit}
			<div class="pagination-footer">
				<button type="button" class="btn-show-more" onclick={() => (storiesLimit += 4)}>
					{t('settings.media.showMoreFem', { count: filteredStories.length - storiesLimit })}
				</button>
			</div>
		{:else if storiesLimit > 4 && filteredStories.length > 4}
			<div class="pagination-footer">
				<button type="button" class="btn-show-less" onclick={() => (storiesLimit = 4)}>
					{t('settings.media.showLess')}
				</button>
			</div>
		{/if}
	{/if}
</SettingsCard>

<style>
	.media-stories-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.media-story-item {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 10px 12px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		transition: background-color 0.15s ease;
	}

	.media-story-item:hover {
		background: var(--bg-subtle);
	}

	.story-preview {
		width: 48px;
		height: 64px;
		flex-shrink: 0;
		border-radius: var(--radius-sm);
		overflow: hidden;
		background: #000;
		position: relative;
		cursor: pointer;
	}

	.story-thumb-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.story-type-badge {
		position: absolute;
		bottom: 3px;
		right: 3px;
		background: rgba(0, 0, 0, 0.7);
		color: var(--text-on-accent);
		font-size: 0.6rem;
		padding: 1px 4px;
		border-radius: 3px;
	}

	.story-details {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.story-caption {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-heading);
		word-break: break-word;
	}

	.no-text {
		color: var(--text-faint);
	}

	.story-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8rem;
		color: var(--text-muted);
		flex-wrap: wrap;
	}

	.meta-dot {
		color: #cbd5e1;
	}

	.meta-size {
		font-weight: 600;
		color: var(--accent-text);
		background: var(--info-soft);
		padding: 2px 6px;
		border-radius: var(--radius-xs);
	}

	.status-chip {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-lg);
	}

	.status-chip.active-chip {
		background: var(--success-soft);
		color: var(--success-text);
		border: 1px solid var(--success-border);
	}

	.status-chip.archived-chip {
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
	}

	.status-chip.expired-chip {
		background: var(--warning-soft);
		color: var(--warning-text);
		border: 1px solid var(--warning-border);
	}

	.visibility-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.75rem;
		font-weight: 500;
		padding: 2px 8px;
		border-radius: var(--radius-lg);
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: 1px solid var(--border-default);
	}

	.retention-chip {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--text-muted);
	}

	.story-actions {
		display: flex;
		gap: 8px;
		flex-shrink: 0;
	}

	.btn-view {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.btn-view:hover {
		background: #bae6fd;
		color: var(--accent-hover);
	}

	@media (max-width: 640px) {
		.media-story-item {
			flex-direction: column;
			align-items: flex-start;
		}

		.story-actions {
			width: 100%;
			justify-content: flex-end;
		}
	}
</style>
