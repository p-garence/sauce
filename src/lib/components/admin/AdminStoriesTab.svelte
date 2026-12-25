<script lang="ts">
	/**
	 * @component AdminStoriesTab
	 * @domain Admin / Stories
	 * @description Onglet de modération des stories éphémères
	 * @responsibilities
	 * - Afficher la liste paginée par curseur des stories de l'instance
	 * - Filtrer par légende ou nom d'auteur
	 * - Indiquer le statut de validité (active, expirée, archivée)
	 * - Supprimer définitivement une story et purger ses fichiers associés
	 * - Charger dynamiquement les stories suivantes
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { untrack, tick } from 'svelte';
	import FormattedDate from '#lib/components/ui/FormattedDate.svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import LoadMoreFooter from '#lib/components/ui/LoadMoreFooter.svelte';
	import type { MenuAction } from '#lib/types/index.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';

	export interface AdminStoryAuthor {
		id?: string;
		username?: string | null;
		name?: string | null;
	}

	export interface AdminStoryItem {
		id: string;
		caption?: string | null;
		author?: AdminStoryAuthor | null;
		mediaType: 'image' | 'video' | string;
		mediaUrl: string;
		canView?: boolean;
		visibility: string;
		viewsCount?: number;
		likesCount?: number;
		expiresAt: string | Date;
		isArchived?: boolean;
		createdAt: string | Date;
	}

	interface Props {
		/** Liste initiale des stories */
		initialStories: AdminStoryItem[];
		/** Curseur initial de pagination */
		initialCursor: string | null;
		/** Nombre total de stories sur l'instance */
		totalStories: number;
	}

	let { initialStories = [], initialCursor = null, totalStories = 0 }: Props = $props();

	let storySearch = $state('');
	let statusFilter = $state<'all' | 'active' | 'archived' | 'expired'>('all');
	let storiesList = $state(untrack(() => [...initialStories]));
	let storiesCursor = $state(untrack(() => initialCursor));
	let isLoadingMoreStories = $state(false);

	let hiddenActionForm = $state<HTMLFormElement>();
	let targetActionUrl = $state('?/deleteStory');
	let selectedStoryId = $state('');

	function submitAction(actionName: string, storyId: string, confirmMessage?: string) {
		if (confirmMessage && !confirm(confirmMessage)) return;
		selectedStoryId = storyId;
		targetActionUrl = `?/${actionName}`;
		tick().then(() => {
			hiddenActionForm?.requestSubmit();
		});
	}

	function getStoryActions(story: AdminStoryItem): MenuAction[] {
		const list: MenuAction[] = [];
		const isExpired = new Date(story.expiresAt) <= new Date();

		if (story.canView !== false) {
			list.push({
				label: t('admin.stories.actionView'),
				onClick: () => {
					window.open(resolve(`story/${story.id}`), '_blank');
				}
			});
		}

		if (!isExpired) {
			list.push({
				label: t('admin.stories.actionArchive'),
				onClick: () => {
					submitAction('archiveStory', story.id, t('admin.stories.confirmArchiveActive'));
				}
			});
		} else if (!story.isArchived) {
			list.push({
				label: t('admin.stories.actionArchive'),
				onClick: () => {
					submitAction('archiveStory', story.id, t('admin.stories.confirmArchiveExpired'));
				}
			});
		}

		list.push({
			label: t('admin.stories.actionDelete'),
			variant: 'danger',
			onClick: () => {
				submitAction('deleteStory', story.id, t('admin.stories.confirmDelete'));
			}
		});

		return list;
	}

	$effect(() => {
		storiesList = [...initialStories];
		storiesCursor = initialCursor;
	});

	async function loadMoreStories() {
		if (!storiesCursor || isLoadingMoreStories) return;
		isLoadingMoreStories = true;
		try {
			const res = await fetch(
				`/api/admin/stories?cursor=${encodeURIComponent(storiesCursor)}&limit=25`
			);
			if (res.ok) {
				const json = await res.json();
				storiesList = [...storiesList, ...json.stories];
				storiesCursor = json.nextCursor;
			}
		} catch (e) {
			console.error('Erreur chargement stories admin:', e);
		} finally {
			isLoadingMoreStories = false;
		}
	}

	const filteredStories = $derived(
		storiesList.filter((s) => {
			const query = storySearch.toLowerCase().trim();
			const matchesQuery =
				!query ||
				(s.caption && s.caption.toLowerCase().includes(query)) ||
				(s.author?.username && s.author.username.toLowerCase().includes(query)) ||
				(s.author?.name && s.author.name.toLowerCase().includes(query));

			if (!matchesQuery) return false;

			if (statusFilter === 'all') return true;
			const isExpired = new Date(s.expiresAt) <= new Date();
			if (statusFilter === 'active') return !isExpired;
			if (statusFilter === 'archived') return isExpired && s.isArchived;
			if (statusFilter === 'expired') return isExpired && !s.isArchived;
			return true;
		})
	);
</script>

<section class="tab-section">
	<form
		method="POST"
		action={targetActionUrl}
		{@attach enhance(() => {
			return async ({ update }) => {
				await update();
			};
		})}
		bind:this={hiddenActionForm}
		class="hidden-form"
	>
		<input type="hidden" name="storyId" value={selectedStoryId} />
	</form>

	<div class="section-toolbar">
		<input
			type="search"
			placeholder={t('admin.stories.searchPlaceholder')}
			bind:value={storySearch}
			class="search-input"
		/>
		<div class="filter-group">
			<button
				type="button"
				class={['filter-btn', { active: statusFilter === 'all' }]}
				onclick={() => (statusFilter = 'all')}
			>
				{t('admin.stories.filterAll')}
			</button>

			<button
				type="button"
				class={['filter-btn', { active: statusFilter === 'active' }]}
				onclick={() => (statusFilter = 'active')}
			>
				{t('admin.stories.filterActive')}
			</button>

			<button
				type="button"
				class={['filter-btn', { active: statusFilter === 'archived' }]}
				onclick={() => (statusFilter = 'archived')}
			>
				{t('admin.stories.filterArchived')}
			</button>

			<button
				type="button"
				class={['filter-btn', { active: statusFilter === 'expired' }]}
				onclick={() => (statusFilter = 'expired')}
			>
				{t('admin.stories.filterExpired')}
			</button>
		</div>
		<span class="results-count">
			{t('admin.stories.resultsCount', { shown: filteredStories.length, total: totalStories })}
		</span>
	</div>

	<div class="table-container">
		<table class="admin-table">
			<thead>
				<tr>
					<th>{t('admin.stories.colAuthor')}</th>
					<th>{t('admin.stories.colPreview')}</th>
					<th>{t('admin.stories.colVisibility')}</th>
					<th>{t('admin.stories.colStatus')}</th>
					<th>{t('admin.stories.colStats')}</th>
					<th>{t('admin.stories.colDate')}</th>
					<th class="actions-header">{t('admin.stories.colActions')}</th>
				</tr>
			</thead>
			<tbody>
				{#each filteredStories as story (story.id)}
					{const isExpired = $derived(new Date(story.expiresAt) <= new Date())}
					<tr>
						<td>
							<strong>
								{story.author?.username
									? formatUserHandle(story.author.username, page.url.host)
									: t('admin.appearance.anonymous')}
							</strong>
							<br />
							<span class="sub-text">{story.author?.name || ''}</span>
						</td>
						<td class="post-content-cell">
							{#if story.canView !== false}
								<div class="story-preview-cell">
									{#if story.mediaType === 'image'}
										<img
											src={story.mediaUrl}
											alt={t('admin.stories.thumbAlt')}
											class="story-thumb"
										/>
									{:else}
										<span class="badge badge-media">{t('admin.stories.videoBadge')}</span>
									{/if}
									<p class="post-snippet">
										{story.caption || t('admin.stories.noCaption')}
									</p>
								</div>
							{:else if isExpired && story.isArchived}
								<div class="archived-content-notice">
									<span class="badge badge-archived">{t('admin.stories.archivedBadge')}</span>
									<span class="sub-text italic">
										{t('admin.stories.archivedHint')}
									</span>
								</div>
							{:else if isExpired}
								<div class="expired-content-notice">
									<span class="badge badge-expired">{t('admin.stories.expiredBadge')}</span>
									<span class="sub-text italic">{t('admin.stories.expiredHint')}</span>
								</div>
							{:else}
								<div class="private-content-warning">
									<span class="badge badge-private">
										{story.visibility === 'followers'
											? t('admin.stories.followersOnlyBadge')
											: story.visibility === 'group'
												? t('admin.stories.groupOnlyBadge')
												: t('admin.stories.privateBadge')}
									</span>
									<span class="sub-text italic">{t('admin.stories.privateHint')}</span>
								</div>
							{/if}
						</td>
						<td>
							<span class="badge badge-vis">{story.visibility}</span>
						</td>
						<td>
							{#if !isExpired}
								<span class="badge badge-active">{t('admin.stories.statusActive')}</span>
							{:else if story.isArchived}
								<span class="badge badge-archived">{t('admin.stories.statusArchived')}</span>
							{:else}
								<span class="badge badge-expired">{t('admin.stories.statusExpired')}</span>
							{/if}
						</td>
						<td>
							<span class="sub-text">
								{t('admin.stories.statsLine', {
									views: story.viewsCount ?? 0,
									likes: story.likesCount ?? 0
								})}
							</span>
						</td>
						<td>
							<FormattedDate date={story.createdAt} class="sub-text" />
						</td>
						<td class="actions-cell">
							<div class="actions-wrapper">
								<ActionMenu actions={getStoryActions(story)} />
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<LoadMoreFooter
		hasMore={Boolean(storiesCursor)}
		loading={isLoadingMoreStories}
		loadedCount={storiesList.length}
		totalCount={totalStories}
		itemLabel={t('admin.stories.loadMoreItemLabel')}
		allLoadedText={t('admin.stories.allLoaded', { count: storiesList.length })}
		onLoadMore={loadMoreStories}
	/>
</section>

<style>
	.filter-group {
		display: inline-flex;
		background: var(--bg-subtle);
		border-radius: var(--radius-md);
		padding: 2px;
		gap: 2px;
	}

	.filter-btn {
		background: none;
		border: none;
		padding: 6px 12px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--text-secondary);
		border-radius: var(--radius-sm);
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.filter-btn:hover {
		color: var(--text-primary);
	}

	.filter-btn.active {
		background: var(--bg-surface);
		color: var(--text-primary);
		font-weight: 600;
		box-shadow: var(--shadow-xs);
	}

	.post-content-cell {
		max-width: 320px;
	}

	.post-snippet {
		margin: 0;
		color: var(--text-heading);
		word-break: break-word;
		font-size: 0.88rem;
	}

	.story-preview-cell {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.story-thumb {
		width: 38px;
		height: 48px;
		border-radius: var(--radius-sm);
		object-fit: cover;
		border: 1px solid var(--border-default);
		flex-shrink: 0;
	}

	.badge-archived {
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.badge-expired {
		background: var(--warning-soft);
		color: var(--warning-text);
	}

	.private-content-warning,
	.archived-content-notice,
	.expired-content-notice {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
</style>
