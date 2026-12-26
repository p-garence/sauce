<!--
  @component InfiniteFeed
  @domain post
  @description Conteneur de défilement infini paginé par curseur pour les listes de publications.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import Feed from './Feed.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { PostData } from '#lib/types/index.ts';

	let {
		posts = [],
		hasMore = false,
		isLoadingMore = false,
		onLoadMore,
		isRefreshing = false,
		onRefresh = undefined,
		endMessage
	}: {
		posts: PostData[];
		hasMore?: boolean;
		isLoadingMore?: boolean;
		onLoadMore?: () => void;
		isRefreshing?: boolean;
		onRefresh?: () => void;
		endMessage?: string;
	} = $props();

	let showFabUp = $state(false);

	onMount(() => {
		const hash = window.location.hash;
		if (!hash || !hash.startsWith('#post-')) return;
		const targetId = hash.slice(1);

		let userScrolled = false;
		const markUserScroll = () => {
			userScrolled = true;
		};
		window.addEventListener('wheel', markUserScroll, { passive: true, once: true });
		window.addEventListener('touchstart', markUserScroll, { passive: true, once: true });

		const alignTarget = () => {
			if (userScrolled) return;
			const el = document.getElementById(targetId);
			if (el) {
				el.scrollIntoView({ block: 'start', behavior: 'instant' });
			}
		};

		// Recale après le premier rendu et après la mise en page des médias au-dessus
		requestAnimationFrame(alignTarget);
		const t1 = setTimeout(alignTarget, 150);
		const t2 = setTimeout(alignTarget, 450);

		return () => {
			clearTimeout(t1);
			clearTimeout(t2);
			window.removeEventListener('wheel', markUserScroll);
			window.removeEventListener('touchstart', markUserScroll);
		};
	});

	$effect(() => {
		const handleScroll = () => {
			showFabUp = window.scrollY > 800;
		};
		window.addEventListener('scroll', handleScroll, { passive: true });
		return () => window.removeEventListener('scroll', handleScroll);
	});
</script>

{#if onRefresh}
	<div class="refresh-zone">
		<button onclick={onRefresh} class="refresh-btn" disabled={isRefreshing}>
			{isRefreshing ? t('feed.infinite.refreshing') : t('feed.infinite.newPosts')}
		</button>
	</div>
{/if}

<Feed {posts} />

<!-- Le parent gère la logique, le composant gère juste l'affichage du bouton -->
{#if hasMore && onLoadMore}
	<div class="load-more-container">
		<button class="load-more-btn" onclick={onLoadMore} disabled={isLoadingMore}>
			{isLoadingMore ? t('common.actions.loadingInProgress') : t('feed.infinite.loadMore')}
		</button>
	</div>
{:else if posts.length > 0}
	<div class="end-message">
		<p>{endMessage ?? t('feed.infinite.upToDate')}</p>
	</div>
{/if}

{#if onRefresh && showFabUp}
	<button class="fab-up" onclick={onRefresh} aria-label={t('feed.infinite.scrollTopAria')}>
		<Icon name="action.up" size={22} color="currentColor" />
	</button>
{/if}

<style>
	/* Zone de rafraîchissement (Haut) */
	.refresh-zone {
		padding: 8px 12px;
		display: flex;
		justify-content: center;
		background: var(--bg-page);
		border-bottom: 1px solid var(--border-subtle);
	}
	.refresh-btn {
		background: var(--bg-subtle);
		border: none;
		color: var(--accent);
		font-weight: 600;
		padding: 8px 16px;
		border-radius: 20px;
		cursor: pointer;
		font-size: 0.9rem;
		transition: background 0.2s;
	}
	.refresh-btn:hover:not(:disabled) {
		background: var(--bg-hover);
	}
	.refresh-btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	/* 👇 NOUVEAUX STYLES POUR LE BOUTON MANUEL (Bas) */
	.load-more-container {
		padding: 32px 16px;
		display: flex;
		justify-content: center;
	}
	.load-more-btn {
		background: var(--bg-surface);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
		padding: 12px 24px;
		border-radius: 24px;
		font-weight: bold;
		font-size: 0.95rem;
		cursor: pointer;
		transition: all 0.2s;
		box-shadow: var(--shadow-sm);
	}
	.load-more-btn:hover:not(:disabled) {
		background: var(--bg-page);
		border-color: var(--border-strong);
	}
	.load-more-btn:disabled {
		opacity: 0.6;
		cursor: wait;
		background: var(--bg-subtle);
	}

	.end-message {
		color: var(--text-muted);
		font-size: 0.9rem;
		text-align: center;
		padding: 20px;
	}

	/* Bouton flottant (FAB) */
	.fab-up {
		position: fixed;
		bottom: calc(var(--nav-height, 60px) + env(safe-area-inset-bottom, 0px) + 20px);
		right: 20px;
		width: 48px;
		height: 48px;
		background-color: var(--bg-surface);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
		border-radius: 50%;
		font-size: 1.2rem;
		cursor: pointer;
		box-shadow: var(--shadow-md);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 90;
		transition:
			transform 0.2s,
			background-color 0.2s;
	}
	.fab-up:hover {
		background-color: var(--bg-subtle);
	}
	.fab-up:active {
		transform: scale(0.9);
	}
	@media (min-width: 640px) {
		.fab-up {
			right: calc(50% - 280px);
		}
	}
</style>
