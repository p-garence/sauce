<script lang="ts">
	import type { UserSearchResult } from '#lib/types/index.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import UserSearch from '#lib/components/profile/UserSearch.svelte';
	import PostSearch from '#lib/components/post/PostSearch.svelte';
	import TopNav from '#lib/components/navigation/TopNav.svelte';
	import { t } from '#lib/i18n/index.ts';

	let activeTab = $state<'posts' | 'users'>('posts');

	export const snapshot = {
		capture: () => activeTab,
		restore: (value: 'posts' | 'users') => {
			activeTab = value;
		}
	};

	function handleUserSelect(user: UserSearchResult) {
		goto(resolve(`profil/${user.username}`), { state: { showBack: true } });
	}
</script>

<div class="explorer-page">
	<TopNav title={t('feed.explorer.title')} />

	<div class="tabs">
		<button
			class={['tab', { active: activeTab === 'posts' }]}
			onclick={() => (activeTab = 'posts')}
		>
			{t('feed.explorer.tabPosts')}
		</button>

		<button
			class={['tab', { active: activeTab === 'users' }]}
			onclick={() => (activeTab = 'users')}
		>
			{t('feed.explorer.tabUsers')}
		</button>
	</div>

	<div class="search-container">
		{#if activeTab === 'posts'}
			<!-- L'ID différent garantit une mémoire séparée -->
			<PostSearch id="explorer_posts" />
		{:else}
			<UserSearch id="explorer_users" onSelect={handleUserSelect} />
		{/if}
	</div>
</div>

<style>
	.explorer-page {
		width: 100%;
		background: var(--bg-surface);
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	/* CSS des onglets */
	.tabs {
		display: flex;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-surface);
		position: sticky;
		top: calc(var(--nav-height, 60px) + env(safe-area-inset-top)); /* Juste sous le header */
		z-index: 10;
	}
	.tab {
		flex: 1;
		padding: 12px;
		border: none;
		background: none;
		font-weight: 600;
		font-size: 0.95rem;
		color: var(--text-muted);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		transition: all 0.2s;
	}
	.tab.active {
		color: var(--primary);
		border-bottom-color: var(--primary);
	}

	.search-container {
		padding: var(--space-4, 16px);
		flex: 1;
	}
</style>
