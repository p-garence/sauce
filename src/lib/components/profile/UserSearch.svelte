<!--
  @component UserSearch
  @domain profile
  @description Composant de recherche d'utilisateurs avec pagination et suivi rapide.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { searchMemory } from '#lib/client/stores/searchMemory.svelte.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import type { UserSearchResult } from '#lib/types/index.ts';
	import SearchInput from '#lib/components/ui/SearchInput.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		onSelect,
		id = 'default',
		excludeUserIds = []
	}: {
		onSelect: (user: UserSearchResult) => void;
		id?: string;
		excludeUserIds?: string[];
	} = $props();

	// svelte-ignore state_referenced_locally
	let query = $state(searchMemory[id]?.query || '');
	// svelte-ignore state_referenced_locally
	let results = $state<UserSearchResult[]>((searchMemory[id]?.results as UserSearchResult[]) || []);
	// svelte-ignore state_referenced_locally
	let nextCursor = $state<string | null>(searchMemory[id]?.nextCursor || null);

	let isLoading = $state(false);
	let isLoadingMore = $state(false);

	let displayedResults = $derived(results.filter((u) => !excludeUserIds.includes(u.id)));

	let timeout: ReturnType<typeof setTimeout>;

	onMount(() => {
		if (results.length === 0) {
			fetchUsers(true);
		}
	});

	function saveState() {
		searchMemory[id] = { query, results, nextCursor };
	}

	async function fetchUsers(isNewSearch = true) {
		if (isNewSearch) {
			isLoading = true;
			nextCursor = null;
		} else {
			isLoadingMore = true;
		}

		try {
			let url = `/api/search-users?q=${encodeURIComponent(query)}`;
			if (excludeUserIds && excludeUserIds.length > 0) {
				url += `&exclude=${encodeURIComponent(excludeUserIds.join(','))}`;
			}
			if (!isNewSearch && nextCursor) {
				url += `&cursor=${encodeURIComponent(nextCursor)}`;
			}

			const res = await fetch(url);
			if (res.ok) {
				const data = await res.json();

				if (isNewSearch) {
					results = data.users;
				} else {
					results = [...results, ...data.users];
				}

				nextCursor = data.nextCursor;
				saveState();
			}
		} catch (err) {
			console.error('Erreur de recherche', err);
		} finally {
			isLoading = false;
			isLoadingMore = false;
		}
	}

	function handleInput() {
		saveState();
		clearTimeout(timeout);
		timeout = setTimeout(() => fetchUsers(true), 300);
	}
</script>

<div class="user-search-component">
	<SearchInput
		bind:value={query}
		oninput={handleInput}
		onclear={handleInput}
		placeholder={t('feed.search.usersPlaceholder')}
		{isLoading}
	/>

	<div class="search-results">
		{#if query.trim() !== '' && displayedResults.length === 0 && !isLoading}
			<div class="no-results">{t('feed.search.noUserFound', { query })}</div>
		{:else if query.trim() === '' && displayedResults.length === 0 && !isLoading}
			<div class="no-results">{t('feed.search.noSuggestions')}</div>
		{/if}

		{#each displayedResults as user, i (user.id)}
			{const currentGroup = $derived(
				user.is_following ? 'abonnements' : user.is_follower ? 'abonnes' : 'autres'
			)}
			{const prevGroup = $derived(
				i > 0
					? displayedResults[i - 1].is_following
						? 'abonnements'
						: displayedResults[i - 1].is_follower
							? 'abonnes'
							: 'autres'
					: null
			)}

			<!-- Si on change de groupe, on affiche un titre -->
			{#if currentGroup !== prevGroup}
				{#if currentGroup === 'abonnements'}
					<div class="section-title {i > 0 ? 'separator' : ''}">
						{t('feed.search.sectionFollowing')}
					</div>
				{:else if currentGroup === 'abonnes'}
					<div class="section-title {i > 0 ? 'separator' : ''}">
						{t('feed.search.sectionFollowers')}
					</div>
				{:else if currentGroup === 'autres' && i > 0}
					<!-- "Autres personnes" ne s'affiche QUE s'il y a eu des abonnements/abonnés avant (i > 0) -->
					<div class="section-title separator">{t('feed.search.sectionOthers')}</div>
				{/if}
			{/if}

			<button class="user-row" onclick={() => onSelect(user)}>
				<Avatar src={user.image} name={user.name} username={user.username} size={44} />

				<div class="user-details">
					<span class="user-name">{user.name || user.username}</span>
					<span class="user-handle">{formatUserHandle(user.username, page.url.host)}</span>
				</div>

				{#if user.is_following && user.is_follower}
					<span class="relation-badge mutual">{t('feed.search.badgeMutual')}</span>
				{:else if user.is_following}
					<span class="relation-badge">{t('feed.search.badgeFollowing')}</span>
				{:else if user.is_follower}
					<span class="relation-badge">{t('feed.search.badgeFollower')}</span>
				{/if}
			</button>
		{/each}

		<!-- Bouton Charger plus -->
		{#if nextCursor}
			<button class="load-more-btn" onclick={() => fetchUsers(false)} disabled={isLoadingMore}>
				{isLoadingMore ? t('common.actions.loading') : t('feed.search.seeMore')}
			</button>
		{/if}
	</div>
</div>

<style>
	.user-search-component {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.section-title {
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--text-faint);
		text-transform: uppercase;
		letter-spacing: 0.5px;
		margin-bottom: var(--space-2);
		padding-left: var(--space-3);
	}

	.section-title.separator {
		margin-top: var(--space-4);
	}

	.search-results {
		display: flex;
		flex-direction: column;
	}
	.no-results {
		padding: var(--space-5);
		text-align: center;
		color: var(--text-muted);
		font-size: 0.9rem;
	}

	.user-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		border: none;
		background: none;
		width: 100%;
		text-align: left;
		cursor: pointer;
		border-radius: var(--radius-lg);
		transition: background var(--transition-normal);
	}
	.user-row:hover {
		background: var(--bg-subtle);
	}

	.user-details {
		display: flex;
		flex-direction: column;
		flex: 1;
		overflow: hidden;
	}
	.user-name {
		font-weight: 600;
		color: var(--text-heading);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.user-handle {
		font-size: 0.85rem;
		color: var(--text-muted);
	}

	.relation-badge {
		font-size: 0.7rem;
		background: var(--accent-soft);
		color: var(--accent-hover);
		padding: 4px 8px;
		border-radius: var(--radius-lg);
		font-weight: 600;
	}
	.relation-badge.mutual {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.load-more-btn {
		width: 100%;
		background: none;
		border: none;
		padding: 16px;
		text-align: center;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--accent);
		cursor: pointer;
		transition: background 0.2s;
		border-radius: var(--radius-lg);
	}
	.load-more-btn:hover:not(:disabled) {
		background: var(--bg-page);
	}
	.load-more-btn:disabled {
		color: var(--text-faint);
		cursor: not-allowed;
	}
</style>
