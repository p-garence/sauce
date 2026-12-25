<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '#lib/i18n/index.ts';
	import { untrack } from 'svelte';
	import InfiniteFeed from '#lib/components/post/InfiniteFeed.svelte';
	import type { PostData } from '#lib/types/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let posts = $state<PostData[]>(untrack(() => data.posts || []));
	let nextCursor = $state<string | null>(untrack(() => data.initialCursor || null));
	let isLoadingMore = $state(false);

	async function loadMore() {
		if (isLoadingMore || !nextCursor) return;
		isLoadingMore = true;

		try {
			const res = await fetch(
				`${resolve('api/posts/public')}?cursor=${encodeURIComponent(nextCursor)}`
			);

			if (!res.ok) return;
			const json = (await res.json()) as {
				posts?: Array<Omit<PostData, 'createdAt'> & { createdAt: string }>;
				nextCursor?: string | null;
			};
			const incoming: PostData[] = (json.posts || []).map((p) => ({
				...p,
				createdAt: new Date(p.createdAt)
			}));

			const existingIds = new Set(posts.map((p) => p.id));
			const deduped = incoming.filter((p) => !existingIds.has(p.id));
			posts = [...posts, ...deduped];
			nextCursor = json.nextCursor || null;
		} catch (err) {
			console.error('Erreur chargement flux public:', err);
		} finally {
			isLoadingMore = false;
		}
	}
</script>

<!--
  @component PublicFeedPage
  @domain feed
  @description Flux public chronologique accessible aux visiteurs non connectés lorsque l'instance est en mode public.
  @responsibilities
  - Présenter l'instance et proposer un accès rapide à la connexion (ou au flux personnel si connecté).
  - Afficher les publications publiques chronologiques des profils publics avec pagination infinie.
-->

<div class="public-feed-page">
	<header class="public-banner">
		<div class="banner-text">
			<span class="public-pill">{t('feed.publicFeed.pill')}</span>
			<h1>{data.instanceName || 'Instance Sauce'}</h1>
			{#if data.instanceDescription}
				<p>{data.instanceDescription}</p>
			{/if}
		</div>
		<div class="banner-actions">
			{#if data.isLoggedIn}
				<a href={resolve('flux')} class="btn-banner-primary">{t('feed.publicFeed.myFeed')}</a>
			{:else}
				<a href={resolve('login')} class="btn-banner-primary">{t('feed.publicFeed.login')}</a>
			{/if}
		</div>
	</header>

	{#if posts.length === 0}
		<div class="empty-public-feed">
			<p>{t('feed.publicFeed.empty')}</p>
		</div>
	{:else}
		<InfiniteFeed
			{posts}
			hasMore={Boolean(nextCursor)}
			{isLoadingMore}
			onLoadMore={loadMore}
			endMessage={t('feed.publicFeed.endMessage')}
		/>
	{/if}
</div>

<style>
	.public-feed-page {
		width: 100%;
		min-height: 100vh;
		background: var(--bg-surface);
	}

	.public-banner {
		max-width: 500px;
		margin: 0 auto;
		padding: 20px 16px 16px;
		border-bottom: 1px solid var(--border-color);
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.banner-text {
		flex: 1;
		min-width: 200px;
	}

	.public-pill {
		display: inline-block;
		font-size: 0.72rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 3px 8px;
		border-radius: var(--radius-full);
		background: var(--info-soft);
		color: var(--accent-text);
		margin-bottom: 6px;
	}

	.banner-text h1 {
		margin: 0;
		font-size: 1.3rem;
		font-weight: 700;
		color: var(--text-default);
	}

	.banner-text p {
		margin: 6px 0 0;
		font-size: 0.9rem;
		color: var(--text-muted);
		line-height: 1.45;
	}

	.banner-actions {
		display: flex;
		align-items: center;
		padding-top: 4px;
	}

	.btn-banner-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 8px 16px;
		border-radius: var(--radius-full);
		background: var(--accent);
		color: var(--text-on-accent);
		text-decoration: none;
		font-size: 0.88rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.empty-public-feed {
		max-width: 500px;
		margin: 48px auto;
		padding: 0 16px;
		text-align: center;
		color: var(--text-muted);
	}
</style>
