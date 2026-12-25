<!--
  @component FeedItemCard
  @domain settings/feeds
  @description Carte d'affichage d'un flux configuré avec badges des règles actives et boutons d'action.
  @responsibilities
    - Afficher le nom et le résumé des filtres du flux (source, groupes, tags, type, tri, exclusion)
    - Proposer le bouton de modification vers le formulaire
    - Gérer la suppression sécurisée avec enhance SvelteKit et réinitialisation de la mémoire du flux
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { StoreAlgorithmEntry, UserFeed, UserGroup } from '#lib/types/index.ts';
	import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant FeedItemCard
	 */
	interface Props {
		/** Flux utilisateur à afficher */
		feed: UserFeed;
		/** Tous les flux existants pour identifier les noms en cas de fusion (blend) */
		feeds: UserFeed[];
		/** Groupes de l'utilisateur pour afficher les noms de groupes ciblés ou exclus */
		groups?: UserGroup[];
		/** Catalogue d'algorithmes actifs pour résoudre le libellé d'un flux recommandé */
		storeAlgorithms?: StoreAlgorithmEntry[];
		/** Autorise la suppression (désactivé s'il ne reste qu'un seul flux) */
		canDelete: boolean;
		/** Callback pour basculer en mode édition */
		onEdit: () => void;
	}

	let { feed, feeds, groups = [], storeAlgorithms = [], canDelete, onEdit }: Props = $props();

	const AVAILABLE_CONTENT_TYPES = $derived([
		{ id: 'text', label: t('settings.feeds.contentTypeText') },
		{ id: 'image', label: t('settings.feeds.contentTypeImage') },
		{ id: 'video', label: t('settings.feeds.contentTypeVideo') },
		{ id: 'carousel', label: t('settings.feeds.contentTypeCarousel') }
	]);

	const CAROUSEL_CHILD_TYPES = $derived([
		{ id: 'image', label: t('settings.feeds.contentTypeImage') },
		{ id: 'video', label: t('settings.feeds.contentTypeVideo') },
		{ id: 'text', label: t('settings.feeds.contentTypeText') }
	]);

	function getFeedName(id?: string | null): string {
		if (!id) return '';
		return feeds.find((f) => f.id === id)?.name || t('settings.feeds.fallbackFeedName');
	}

	function getTimeWindowLabel(window?: string | null): string {
		switch (window) {
			case '24h':
				return t('settings.feeds.timeWindow24h');
			case '30d':
				return t('settings.feeds.timeWindow30d');
			case 'all':
				return t('settings.feeds.timeWindowAll');
			case '7d':
			default:
				return t('settings.feeds.timeWindow7d');
		}
	}
	function getAlgoLabel(currentFeed: UserFeed): string {
		const match = storeAlgorithms.find(
			(e) =>
				e.manifest.id === currentFeed.recoAlgoId &&
				(!currentFeed.recoServerId || e.serverId === currentFeed.recoServerId)
		);
		return match?.manifest.name || currentFeed.recoAlgoId || t('settings.feeds.fallbackAlgoName');
	}
</script>

<div class="feed-card">
	<div class="feed-info">
		<h3>{feed.name}</h3>
		<div class="feed-badges">
			{#if feed.source === 'public'}
				<span class="badge">{t('settings.feeds.sourcePublic')}</span>
			{:else if feed.source === 'following'}
				<span class="badge">{t('settings.feeds.sourceFollowing')}</span>
			{:else if feed.source === 'groups'}
				{const selectedGroupNames = $derived(
					groups.filter((g) => feed.groupIds?.includes(g.id)).map((g) => g.name)
				)}
				<span class="badge badge-group">
					{t('settings.feeds.badgeGroups', {
						names:
							selectedGroupNames.length > 0
								? selectedGroupNames.join(', ')
								: t('settings.feeds.badgeNoGroup')
					})}
				</span>
			{:else if feed.source === 'blend'}
				<span class="badge badge-blend">
					{t('settings.feeds.badgeBlend', {
						ratioA: feed.blendRatio || 50,
						feedA: getFeedName(feed.blendFeedAId),
						ratioB: 100 - (feed.blendRatio || 50),
						feedB: getFeedName(feed.blendFeedBId)
					})}
				</span>
			{:else if feed.source === 'rss'}
				<span class="badge badge-rss">
					<Icon name="source.rss" size={12} />
					{t('settings.feeds.badgeRss', { count: feed.rssUrls?.length || 0 })}
				</span>
			{:else if feed.source === 'friends_network'}
				<span class="badge badge-federation">{t('settings.feeds.sourceFederation')}</span>
			{:else if feed.source === 'recommended'}
				<span class="badge badge-algo">
					{t('settings.feeds.badgeAlgo', { name: getAlgoLabel(feed) })}
				</span>
			{/if}

			{#if feed.source !== 'blend' && feed.source !== 'rss' && feed.source !== 'recommended' && (feed.tagFilterMode ? feed.tagFilterMode !== 'all' : true) && feed.includeTags && feed.includeTags.length > 0}
				<span
					class={['badge', 'badge-tag', { 'badge-excluded': feed.tagFilterMode === 'exclude' }]}
				>
					{feed.tagFilterMode === 'exclude'
						? t('settings.feeds.badgeTagsExclude')
						: t('settings.feeds.badgeTagsInclude')}
					{feed.includeTags.map((tag) => `#${tag}`).join(' ')}
				</span>
			{/if}

			{#if feed.source !== 'blend' && feed.source !== 'rss' && feed.source !== 'recommended'}
				{#if feed.sortMode === 'trending'}
					<span class="badge badge-trending">{t('settings.feeds.badgeSortTrending')}</span>
				{:else if feed.sortMode === 'oldest'}
					<span class="badge badge-oldest">{t('settings.feeds.badgeSortOldest')}</span>
				{:else if feed.sortMode === 'discussed'}
					<span class="badge badge-discussed">{t('settings.feeds.badgeSortDiscussed')}</span>
				{:else if feed.sortMode === 'random'}
					<span class="badge badge-random">{t('settings.feeds.badgeSortRandom')}</span>
				{:else}
					<span class="badge">{t('settings.feeds.badgeSortChrono')}</span>
				{/if}

				{#if feed.sortMode && feed.sortMode !== 'chrono'}
					<span class="badge badge-time">{getTimeWindowLabel(feed.timeWindow)}</span>
				{/if}
			{/if}

			{#if feed.source !== 'rss' && feed.hideSeen}
				<span class="badge badge-seen">{t('settings.feeds.badgeHideSeen')}</span>
			{/if}
			{#if feed.showStories === false}
				<span class="badge badge-seen">{t('settings.feeds.badgeNoStories')}</span>
			{/if}

			{#if feed.source !== 'blend' && feed.source !== 'rss' && feed.contentTypeFilterMode && feed.contentTypeFilterMode !== 'all' && feed.contentTypes && feed.contentTypes.length > 0}
				<span class="badge badge-filter">
					{feed.contentTypeFilterMode === 'include'
						? t('settings.feeds.badgeTypesInclude')
						: t('settings.feeds.badgeTypesExclude')}
					{feed.contentTypes
						.map((ct) => AVAILABLE_CONTENT_TYPES.find((c) => c.id === ct)?.label || ct)
						.join(', ')}
				</span>
			{/if}

			{#if feed.source !== 'blend' && feed.source !== 'rss' && feed.carouselContentTypeFilterMode && feed.carouselContentTypeFilterMode !== 'all' && feed.carouselContentTypes && feed.carouselContentTypes.length > 0}
				<span class="badge badge-filter">
					{feed.carouselContentTypeFilterMode === 'include'
						? t('settings.feeds.badgeCarouselInclude')
						: t('settings.feeds.badgeCarouselExclude')}
					{feed.carouselContentTypes
						.map((ct) => CAROUSEL_CHILD_TYPES.find((c) => c.id === ct)?.label || ct)
						.join(', ')}
				</span>
			{/if}

			{#if feed.source !== 'blend' && feed.source !== 'rss' && feed.excludedGroupIds && feed.excludedGroupIds.length > 0}
				{const excludedNames = $derived(
					groups.filter((g) => feed.excludedGroupIds?.includes(g.id)).map((g) => g.name)
				)}
				{#if excludedNames.length > 0}
					<span class="badge badge-excluded">
						{t('settings.feeds.badgeExcludedGroups', { names: excludedNames.join(', ') })}
					</span>
				{/if}
			{/if}
		</div>
	</div>

	<div class="feed-actions">
		<button class="btn-icon" onclick={onEdit} aria-label={t('settings.feeds.editAria')}>
			<Icon name="action.edit" size={16} />
		</button>
		{#if canDelete}
			<form
				method="POST"
				action="?/deleteFeed"
				{@attach enhance(() => {
					clearMainFeedState();
					return async ({ update }) => {
						await update();
					};
				})}
			>
				<input type="hidden" name="feedId" value={feed.id} />
				<button class="btn-icon danger" type="submit" aria-label={t('settings.feeds.deleteAria')}>
					<Icon name="action.delete" size={16} />
				</button>
			</form>
		{/if}
	</div>
</div>

<style>
	.feed-card {
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		background: var(--bg-page);
	}

	.feed-info h3 {
		margin: 0 0 8px 0;
		font-size: 1.1rem;
		color: var(--text-primary);
	}

	.feed-badges {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.badge {
		font-size: 0.8rem;
		background: var(--bg-hover);
		color: var(--text-secondary);
		padding: 4px 8px;
		border-radius: var(--radius-lg);
		font-weight: 500;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.badge-seen {
		background: var(--warning-soft);
		color: var(--warning-text);
	}

	.badge-group {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.badge-blend {
		background: var(--purple-soft);
		color: var(--purple-text);
		font-weight: 600;
	}

	.badge-rss {
		background: var(--warning-soft);
		color: var(--warning-text);
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.badge-tag {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.badge-trending {
		background: var(--warning-soft);
		color: var(--warning-text);
		font-weight: 600;
	}

	.badge-discussed {
		background: var(--success-soft);
		color: var(--success-text);
		font-weight: 600;
	}

	.badge-random {
		background: var(--purple-soft);
		color: var(--purple-text);
		font-weight: 600;
	}

	.badge-oldest {
		background: var(--bg-subtle);
		color: var(--text-secondary);
		font-weight: 600;
	}

	.badge-time {
		background: var(--bg-page);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
		font-weight: 500;
	}

	.badge-filter {
		background: var(--info-soft);
		color: var(--info-text);
		font-weight: 600;
	}

	.badge-excluded {
		background: var(--danger-soft);
		color: var(--danger-text);
		font-weight: 600;
	}

	.badge-federation {
		background: var(--info-soft);
		color: var(--accent-text);
		font-weight: 600;
	}

	.badge-algo {
		background: var(--accent-soft);
		color: var(--accent-text);
		font-weight: 600;
	}

	.feed-actions {
		display: flex;
		gap: 8px;
		flex-shrink: 0;
	}

	.btn-icon {
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		padding: 8px;
		cursor: pointer;
		transition: background 0.2s;
	}

	.btn-icon:hover {
		background: var(--bg-subtle);
	}

	.btn-icon.danger:hover {
		background: var(--danger-soft);
		border-color: var(--danger-border);
	}
</style>
