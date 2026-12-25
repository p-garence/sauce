<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { SvelteURLSearchParams, SvelteDate } from 'svelte/reactivity';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import PostGrid from '#lib/components/post/PostGrid.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { PostData, PostSortMode, SerializedPost } from '#lib/types/index.ts';

	let { data } = $props();

	let postsPerGrid = $derived(data.instanceSettings?.performanceSettings?.postsPerGrid || 6);

	let sortMode = $state<PostSortMode>('chrono');
	let posts = $state<PostData[]>([]);
	let nextCursor = $state<string | null>(null);
	let isLoadingMore = $state(false);

	$effect(() => {
		sortMode = data.sortMode || 'chrono';
		posts = data.posts || [];
		nextCursor = data.postsCursor;
	});

	const hasMore = $derived(!!nextCursor);
	const postCount = $derived(data.tag?.postCount ?? posts.length);

	async function changeSort(newSort: PostSortMode) {
		if (sortMode === newSort && posts.length > 0) return;
		sortMode = newSort;

		const params = new SvelteURLSearchParams(page.url.searchParams.toString());
		params.set('sort', newSort);
		// @ts-expect-error path resolution with query
		const newPath = resolve(`${page.url.pathname}?${params.toString()}`);
		goto(newPath, { replace: true, reset: false });

		try {
			isLoadingMore = true;
			const res = await fetch(
				`/api/tag-posts?tag=${encodeURIComponent(data.tagName)}&sort=${newSort}&numberOfPost=${postsPerGrid}`
			);
			if (res.ok) {
				const json = await res.json();
				posts = json.posts.map((p: SerializedPost) => ({
					...p,
					createdAt: new SvelteDate(p.createdAt)
				}));
				nextCursor = json.nextCursor;
			}
		} catch (err) {
			console.error('Erreur changement de tri tag:', err);
		} finally {
			isLoadingMore = false;
		}
	}

	async function loadMore() {
		if (isLoadingMore || !nextCursor) return;
		isLoadingMore = true;

		try {
			const res = await fetch(
				`/api/tag-posts?tag=${encodeURIComponent(data.tagName)}&sort=${sortMode}&cursor=${encodeURIComponent(nextCursor)}&numberOfPost=${postsPerGrid}`
			);
			if (res.ok) {
				const json = await res.json();
				const formatted = json.posts.map((p: SerializedPost) => ({
					...p,
					createdAt: new SvelteDate(p.createdAt)
				}));
				posts = [...posts, ...formatted];
				nextCursor = json.nextCursor;
			}
		} catch (err) {
			console.error('Erreur chargement tag posts:', err);
		} finally {
			isLoadingMore = false;
		}
	}
</script>

<div class="tag-page">
	<PageHeader title="#{data.tagName}" back_location={data.sessionUser ? '/flux' : '/public'} />

	<header class="tag-header">
		<div class="tag-icon-circle">#</div>
		<div class="tag-details">
			<h1 class="tag-title">#{data.tagName}</h1>
			<p class="tag-stats">
				{t('feed.tagPage.postsCount', { count: postCount })}
			</p>
		</div>
	</header>

	<div class="tag-tabs">
		<button
			class="tab-btn {sortMode === 'chrono' ? 'active' : ''}"
			onclick={() => changeSort('chrono')}
		>
			{t('feed.tagPage.sortNewest')}
		</button>
		<button
			class="tab-btn {sortMode === 'popular' ? 'active' : ''}"
			onclick={() => changeSort('popular')}
		>
			{t('feed.tagPage.sortPopular')}
		</button>
	</div>

	<main class="tag-content">
		<PostGrid {posts} {sortMode} {hasMore} {isLoadingMore} onLoadMore={loadMore} />
	</main>
</div>

<style>
	.tag-page {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		padding-bottom: calc(var(--nav-height, 60px) + env(safe-area-inset-bottom) + 20px);
	}

	.tag-header {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 20px 16px;
		background: var(--bg-surface);
		border-bottom: 1px solid var(--border-color);
	}

	.tag-icon-circle {
		width: 54px;
		height: 54px;
		border-radius: 50%;
		background: linear-gradient(135deg, #0ea5e9, #0284c7);
		color: var(--text-on-accent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 1.8rem;
		font-weight: 800;
		box-shadow: var(--shadow-md);
		flex-shrink: 0;
	}

	.tag-details {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tag-title {
		margin: 0;
		font-size: 1.35rem;
		font-weight: 800;
		color: var(--text-primary);
		word-break: break-all;
	}

	.tag-stats {
		margin: 0;
		font-size: 0.85rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.tag-tabs {
		display: flex;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-surface);
		position: sticky;
		top: 52px;
		z-index: 10;
	}

	.tab-btn {
		flex: 1;
		padding: 14px 8px;
		border: none;
		background: none;
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
		position: relative;
		transition: color 0.15s;
		text-align: center;
	}

	.tab-btn:hover {
		color: var(--text-primary);
	}

	.tab-btn.active {
		color: var(--primary);
	}

	.tab-btn.active::after {
		content: '';
		position: absolute;
		bottom: 0;
		left: 20%;
		right: 20%;
		height: 3px;
		background: var(--primary);
		border-radius: 3px 3px 0 0;
	}

	.tag-content {
		width: 100%;
		flex: 1;
	}
</style>
