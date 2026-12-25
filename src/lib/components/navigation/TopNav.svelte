<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import NotificationMenu from '#lib/components/navigation/NotificationMenu.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { Snippet } from 'svelte';

	interface FeedOption {
		id: string;
		name: string;
		source?: string | null;
		sortMode?: string | null;
	}

	// 1. Les props permettent d'adapter le centre du Header selon la page
	let {
		title,
		showFeedSelector = false,
		feeds = [],
		selectedFeed = '',
		isChangingFeed = false,
		onFeedChange,
		rightAction
	}: {
		title?: string;
		showFeedSelector?: boolean;
		feeds?: FeedOption[];
		selectedFeed?: string;
		isChangingFeed?: boolean;
		onFeedChange?: (feedId: string) => void;
		rightAction?: Snippet;
	} = $props();

	let user = $derived(page.data.sessionUser);
	let isFeedMenuOpen = $state(false);
	let menuWrapperRef = $state<HTMLDivElement | null>(null);

	let activeFeed = $derived(feeds.find((f) => f.id === selectedFeed) || feeds[0] || null);

	function getSourceShortLabel(source?: string | null): string {
		switch (source) {
			case 'friends_network':
				return t('feed.topNav.sources.friends_network');
			case 'following':
				return t('feed.topNav.sources.following');
			case 'groups':
				return t('feed.topNav.sources.groups');
			case 'blend':
				return t('feed.topNav.sources.blend');
			case 'rss':
				return t('feed.topNav.sources.rss');
			case 'recommended':
				return t('feed.topNav.sources.recommended');
			case 'public':
			default:
				return t('feed.topNav.sources.public');
		}
	}

	function selectFeed(feedId: string) {
		isFeedMenuOpen = false;
		if (onFeedChange && feedId !== selectedFeed) {
			onFeedChange(feedId);
		}
	}

	function handleWindowClick(e: MouseEvent) {
		if (!isFeedMenuOpen) return;
		if (menuWrapperRef && !menuWrapperRef.contains(e.target as Node)) {
			isFeedMenuOpen = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (isFeedMenuOpen && e.key === 'Escape') {
			isFeedMenuOpen = false;
		}
	}
</script>

<!--
  @component TopNav
  @domain navigation
  @description Barre de navigation supérieure principale (flux, recherche, notifications, profil).
-->

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<header class="top-nav">
	<!-- GAUCHE : L'utilisateur -->

	<a href={resolve(`profil/${user.username}`)} class="profile-link">
		<div class="avatar-mini">
			{#if user.image}
				<img src={user.image} alt="Avatar" />
			{:else}
				<div class="placeholder">{user.username?.charAt(0).toUpperCase() || '?'}</div>
			{/if}
		</div>
		<span class="username">{user.username || t('feed.topNav.profileFallback')}</span>
	</a>

	<!-- CENTRE : Sélecteur de flux OU Titre de la page -->
	<div class="center-content">
		{#if showFeedSelector}
			<div class="feed-selector-wrapper" bind:this={menuWrapperRef}>
				<button
					type="button"
					class={['feed-selector', { loading: isChangingFeed, open: isFeedMenuOpen }]}
					disabled={isChangingFeed}
					aria-haspopup="listbox"
					aria-expanded={isFeedMenuOpen}
					onclick={() => (isFeedMenuOpen = !isFeedMenuOpen)}
				>
					<span class="feed-selector-label">
						{activeFeed?.name || t('feed.topNav.feedFallback')}
					</span>
					<span class="feed-selector-chevron" aria-hidden="true">▾</span>
				</button>

				{#if isFeedMenuOpen}
					<div class="feed-dropdown" role="listbox" aria-label={t('feed.topNav.chooseFeedAria')}>
						<div class="feed-dropdown-list">
							{#each feeds as feed (feed.id)}
								{const isSelected = $derived(feed.id === selectedFeed)}
								<button
									type="button"
									role="option"
									aria-selected={isSelected}
									class={['feed-option', { active: isSelected }]}
									onclick={() => selectFeed(feed.id)}
								>
									<span class="feed-option-main">
										<span class="feed-option-name">{feed.name}</span>
										{#if feed.source}
											<span class="feed-option-source">{getSourceShortLabel(feed.source)}</span>
										{/if}
									</span>
									{#if isSelected}
										<span class="feed-option-check" aria-hidden="true">✓</span>
									{/if}
								</button>
							{/each}
						</div>

						<div class="feed-dropdown-footer">
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={`${resolve('parametres')}?tab=feeds`}
								class="feed-manage-link"
								onclick={() => (isFeedMenuOpen = false)}
							>
								<Icon name="nav.settings" size={14} />
								<span>{t('feed.topNav.manageFeeds')}</span>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</div>
					</div>
				{/if}
			</div>
		{:else if title}
			<h2 class="page-title">{title}</h2>
		{/if}
	</div>

	<!-- DROITE : Notifications -->
	<div class="right-content">
		{#if rightAction}
			{@render rightAction()}
		{:else}
			<NotificationMenu />
		{/if}
	</div>
</header>

<div class="top-nav-spacer"></div>

<style>
	.top-nav {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		padding: env(safe-area-inset-top) var(--space-2, 8px) 0 var(--space-2, 8px);
		min-height: var(--nav-height, 60px);

		display: flex;
		justify-content: space-between;
		align-items: center;
		z-index: var(--z-nav, 100);

		background: var(--bg-surface-glass);
		backdrop-filter: blur(10px);
		border-bottom: 1px solid var(--border-color);
	}

	@media (min-width: 640px) {
		.top-nav {
			left: 50%;
			transform: translateX(-50%);
			max-width: var(--max-content-width, 600px);
			border-left: 1px solid var(--border-color);
			border-right: 1px solid var(--border-color);
		}
	}

	.top-nav-spacer {
		height: calc(var(--nav-height, 60px) + env(safe-area-inset-top));
	}

	/* GAUCHE */
	.profile-link {
		display: flex;
		align-items: center;
		gap: 8px;
		text-decoration: none;
		color: var(--text-default);
		flex: 1; /* Prend l'espace disponible */
		min-width: 0;
	}
	.avatar-mini {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		overflow: hidden;
		background: var(--border-color);
		flex-shrink: 0;
	}
	.avatar-mini img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.placeholder {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: bold;
		color: var(--text-muted);
		font-size: 0.9rem;
	}
	.username {
		font-weight: 600;
		font-size: 0.95rem;
		max-width: 100px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* CENTRE */
	.center-content {
		flex: 1.5; /* Plus d'espace pour le centre */
		display: flex;
		justify-content: center;
		min-width: 0;
		padding: 0 8px;
	}
	.page-title {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--text-default);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.feed-selector-wrapper {
		position: relative;
		max-width: 100%;
		display: flex;
		justify-content: center;
	}
	.feed-selector {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background-color: var(--bg-default);
		border: 1px solid transparent;
		padding: 6px 12px;
		border-radius: var(--radius-md);
		font-weight: 700;
		font-size: 0.9rem;
		color: var(--text-default);
		cursor: pointer;
		max-width: 100%;
		transition:
			background-color 0.15s ease,
			border-color 0.15s ease;
	}
	.feed-selector:hover,
	.feed-selector.open {
		background-color: var(--border-color);
	}
	.feed-selector.loading {
		opacity: 0.5;
		cursor: wait;
	}
	.feed-selector-label {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.feed-selector-chevron {
		font-size: 0.78rem;
		opacity: 0.7;
		flex-shrink: 0;
		transition: transform 0.15s ease;
	}
	.feed-selector.open .feed-selector-chevron {
		transform: rotate(180deg);
	}

	.feed-dropdown {
		position: absolute;
		top: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%);
		min-width: 220px;
		max-width: min(300px, calc(100vw - 24px));
		background: var(--bg-surface);
		border: 1px solid var(--border-color);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		overflow: hidden;
		z-index: calc(var(--z-nav, 100) + 10);
	}
	.feed-dropdown-list {
		max-height: 280px;
		overflow-y: auto;
		padding: 4px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.feed-option {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 10px;
		border: none;
		border-radius: var(--radius-md);
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: var(--text-default);
		transition: background-color 0.12s ease;
	}
	.feed-option:hover {
		background: var(--bg-default);
	}
	.feed-option.active {
		background: rgba(14, 165, 233, 0.1);
		color: var(--primary);
	}
	.feed-option-main {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 1px;
	}
	.feed-option-name {
		font-size: 0.9rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.feed-option-source {
		font-size: 0.72rem;
		color: var(--text-muted);
	}
	.feed-option.active .feed-option-source {
		color: var(--primary);
		opacity: 0.85;
	}
	.feed-option-check {
		font-size: 0.85rem;
		font-weight: 700;
		flex-shrink: 0;
	}
	.feed-dropdown-footer {
		border-top: 1px solid var(--border-color);
		padding: 4px;
	}
	.feed-manage-link {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: var(--radius-md);
		text-decoration: none;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-muted);
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}
	.feed-manage-link:hover {
		background: var(--bg-default);
		color: var(--text-default);
	}

	/* DROITE */
	.right-content {
		flex: 1;
		display: flex;
		justify-content: flex-end;
	}

	@media (max-width: 380px) {
		.username {
			display: none;
		}
		.feed-selector {
			font-size: 0.85rem;
		}
	}
</style>
