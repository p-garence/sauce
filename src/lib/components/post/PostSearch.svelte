<!--
  @component PostSearch
  @domain post
  @description Barre de recherche et de filtrage de publications.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { searchMemory } from '#lib/client/stores/searchMemory.svelte.ts';
	import type { PostData } from '#lib/types/index.ts';
	import { page } from '$app/state';
	import PostGrid from '#lib/components/post/PostGrid.svelte';
	import SortSelect from '#lib/components/ui/SortSelect.svelte';
	import SearchInput from '#lib/components/ui/SearchInput.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { id = 'default_posts' }: { id?: string } = $props();

	// Initialisation depuis la RAM
	// svelte-ignore state_referenced_locally
	let query = $state(searchMemory[id]?.query || '');
	// svelte-ignore state_referenced_locally
	let results = $state<PostData[]>((searchMemory[id]?.results as PostData[]) || []);
	// svelte-ignore state_referenced_locally
	let nextCursor = $state<string | null>(searchMemory[id]?.nextCursor || null);
	// svelte-ignore state_referenced_locally
	let sortMode = $state<'chrono' | 'popular' | 'popular_week'>(
		(searchMemory[id]?.sortMode as 'chrono' | 'popular' | 'popular_week') || 'chrono'
	);
	let isLoading = $state(false);
	let isLoadingMore = $state(false);
	let timeout: ReturnType<typeof setTimeout>;

	onMount(() => {
		// Au montage, si c'est vide, on fetch les posts par défaut (du réseau)
		if (results.length === 0) fetchPosts(true);
	});

	function saveState() {
		searchMemory[id] = { query, results, nextCursor, sortMode };
	}

	async function fetchPosts(isNewSearch = true) {
		if (isNewSearch) {
			isLoading = true;
			nextCursor = null;
		} else {
			isLoadingMore = true;
		}

		try {
			const postsLimit = page.data.instanceSettings?.performanceSettings?.postsPerGrid || 6;
			let url = `/api/search-posts?q=${encodeURIComponent(query)}&sort=${sortMode}&limit=${postsLimit}`;
			if (!isNewSearch && nextCursor) {
				url += `&cursor=${encodeURIComponent(nextCursor)}`;
			}

			const res = await fetch(url);
			if (res.ok) {
				const data = await res.json();
				if (isNewSearch) {
					results = data.posts;
				} else {
					const existingIds = new Set(results.map((p) => p.id));
					const uniqueNewPosts = data.posts.filter((p: PostData) => !existingIds.has(p.id));
					results = [...results, ...uniqueNewPosts];
				}
				nextCursor = data.nextCursor;
				saveState();
			}
		} catch (err) {
			console.error('Erreur', err);
		} finally {
			isLoading = false;
			isLoadingMore = false;
		}
	}

	function handleInput() {
		saveState();
		clearTimeout(timeout);
		timeout = setTimeout(() => fetchPosts(true), 400);
	}

	function handleSortChange() {
		saveState();
		fetchPosts(true); // On relance à zéro si on change le type de tri
	}
</script>

<div class="post-search-component">
	<div class="search-header">
		<SearchInput
			bind:value={query}
			oninput={handleInput}
			onclear={handleInput}
			placeholder={t('feed.search.postsPlaceholder')}
			{isLoading}
		/>

		<SortSelect
			bind:value={sortMode}
			onChange={handleSortChange}
			options={[
				{ value: 'chrono', label: t('feed.search.sortRecent') },
				{ value: 'popular_week', label: t('feed.search.sortPopularWeek') },
				{ value: 'popular', label: t('feed.search.sortPopular') }
			]}
		/>
	</div>

	<!-- On utilise PostGrid en lui passant nos résultats, sans 'username' -->
	<PostGrid
		posts={results}
		hasMore={!!nextCursor}
		{isLoadingMore}
		onLoadMore={() => fetchPosts(false)}
	/>
</div>

<style>
	.post-search-component {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.search-header {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
</style>
