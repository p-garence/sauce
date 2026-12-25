<script lang="ts">
	/**
	 * @component ProfilePage
	 * @domain Profile
	 * @description Page de profil utilisateur avec grilles de publications, stories et favoris
	 * @responsibilities
	 * - Orchestrer l'en-tête de profil (ProfileHeader) et les onglets (ProfileNavTabs)
	 * - Initialiser et piloter les flux de posts et de likes via `useFeed`
	 * - Gérer la visionneuse de stories (StoryViewerModal)
	 */
	import { resolve } from '$app/paths';
	import PostGrid from '#lib/components/post/PostGrid.svelte';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import SortSelect from '#lib/components/ui/SortSelect.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { useFeed } from '#lib/client/stores/useFeed.svelte.ts';
	import { goto, invalidateAll } from '$app/navigation';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { page } from '$app/state';
	import StoryViewerModal from '#lib/components/stories/StoryViewerModal.svelte';
	import ProfileHeader from '#lib/components/profile/ProfileHeader.svelte';
	import ProfileNavTabs from '#lib/components/profile/ProfileNavTabs.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { StoryBundle, StoryItem } from '#lib/types/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let postsPerGrid = $derived(data.instanceSettings?.performanceSettings?.postsPerGrid || 6);

	let currentTab = $state<'posts' | 'likes'>('posts');
	let serverFollowers = $derived(data.stats.followers);
	let localFollowersDelta = $state(0);
	let followersCount = $derived(serverFollowers + localFollowersDelta);

	export const snapshot = {
		capture: () => currentTab,
		restore: (value: 'posts' | 'likes') => {
			currentTab = value;
		}
	};

	// 1. Hook pour les publications (posts)
	const postsFeed = useFeed(() => ({
		loadNumber: postsPerGrid,
		username: data.profile.username || data.profile.id,
		profileId: data.profile.id,
		feedType: 'posts',
		initialPosts: data.posts,
		initialCursor: data.postsCursor,
		initialSortMode: data.sortMode
	}));

	// 2. Hook pour les favoris (likes)
	const likesFeed = useFeed(() => ({
		loadNumber: postsPerGrid,
		username: data.profile.username || data.profile.id,
		profileId: data.profile.id,
		feedType: 'likes',
		initialPosts: data.likedPosts || [],
		initialCursor: data.likesCursor,
		initialSortMode: data.sortMode
	}));

	async function handleSortChange() {
		const activeFeed = currentTab === 'posts' ? postsFeed : likesFeed;

		const params = new SvelteURLSearchParams(page.url.searchParams.toString());
		params.set('sort', activeFeed.sortMode);

		// @ts-expect-error no way to implement this with good types
		const newPath = resolve(`${page.url.pathname}?${params.toString()}`);

		goto(newPath, { replace: true, reset: false });

		try {
			const type = currentTab === 'posts' ? 'posts' : 'likes';
			const res = await fetch(
				`/api/user-posts?authorId=${data.profile.id}&type=${type}&sort=${activeFeed.sortMode}&numberOfPost=${postsPerGrid}`
			);

			if (res.ok) {
				const json = await res.json();
				activeFeed.reset(json.posts, json.nextCursor);
			}
		} catch (err) {
			console.error('Erreur de tri', err);
		}
	}

	let storyBundle = $derived<StoryBundle | null>(data.storyBundle || null);
	let isStoryViewerOpen = $state(false);

	function handleAvatarClick() {
		if (storyBundle && storyBundle.stories.length > 0) {
			isStoryViewerOpen = true;
		}
	}

	function handleStoryViewed(storyId: string) {
		if (!storyBundle) return;
		const st = storyBundle.stories.find((s) => s.id === storyId);
		if (st) {
			st.isViewed = true;
			storyBundle.hasUnviewed = storyBundle.stories.some((s) => !s.isViewed);
		}
	}

	function handleStoryDeleted(storyId: string) {
		if (!storyBundle) return;
		storyBundle.stories = storyBundle.stories.filter((s) => s.id !== storyId);
		if (storyBundle.stories.length === 0) {
			storyBundle = null;
			isStoryViewerOpen = false;
		}
	}

	function handleStoryUpdated(updatedStory: StoryItem) {
		if (!storyBundle) return;
		const idx = storyBundle.stories.findIndex((s) => s.id === updatedStory.id);
		if (idx !== -1) {
			storyBundle.stories[idx] = { ...storyBundle.stories[idx], ...updatedStory };
			storyBundle.hasGroupStory = storyBundle.stories.some((s) => s.groupId !== null);
			if (updatedStory.groupColor) {
				storyBundle.primaryGroupColor = updatedStory.groupColor;
			}
		}
	}

	function handleStoryLiked(storyId: string, isLiked: boolean, likesCount?: number) {
		if (!storyBundle) return;
		const st = storyBundle.stories.find((s) => s.id === storyId);
		if (st) {
			st.isLiked = isLiked;
			if (typeof likesCount === 'number') {
				st.likesCount = likesCount;
			}
		}
	}
</script>

<div class="profile-page">
	<PageHeader
		title={data.isLocked && !data.sessionUser
			? t('feed.profilePage.privateTitle')
			: data.profile.name || data.profile.username || ''}
		username={data.isLocked && !data.sessionUser ? '' : data.profile.username || ''}
		back_location={data.sessionUser ? '/flux' : '/public'}
	/>

	{#if data.isLocked && !data.sessionUser}
		<section class="private-profile-gate">
			<div class="private-lock-icon">
				<Icon name="status.lock" size={28} />
			</div>
			<h2>{t('feed.profilePage.privateHeading')}</h2>

			<p>{t('feed.profilePage.privateVisitorHint')}</p>

			<a href={resolve('login')} class="btn-login-gate">{t('feed.profilePage.loginButton')}</a>
		</section>
	{:else}
		{#if data.profile.movedToHandle}
			<div class="migrated-account-banner" role="status">
				<span>
					{t('feed.profilePage.migratedPrefix')}
					<a href={resolve(`profil/${encodeURIComponent(data.profile.movedToHandle)}`)}>
						@{data.profile.movedToHandle}
					</a>.
				</span>
			</div>
		{/if}

		<ProfileHeader
			profile={data.profile}
			isOwnProfile={data.isOwnProfile}
			isFollowing={data.isFollowing}
			isPending={data.isPending}
			stats={data.stats}
			{followersCount}
			lazyMutuals={data.lazy?.mutuals}
			pendingCount={data.pendingCount}
			{storyBundle}
			isLocked={data.isLocked}
			isLoggedIn={Boolean(data.sessionUser)}
			onAvatarClick={handleAvatarClick}
			onFollowToggle={(newState) => {
				if (newState === 'following') {
					localFollowersDelta = 1;
					if (data.isLocked) {
						void invalidateAll();
					}
				} else if (newState === 'none') {
					localFollowersDelta = -1;
				}
			}}
		/>

		{#if data.isLocked}
			<section class="private-profile-gate compact">
				<div class="private-lock-icon">
					<Icon name="status.lock" size={24} />
				</div>
				<h2>{t('feed.profilePage.privateHeading')}</h2>
				<p>{t('feed.profilePage.privateMemberHint')}</p>
			</section>
		{:else}
			{#if data.isOwnProfile}
				<ProfileNavTabs activeTab={currentTab} onTabChange={(tab) => (currentTab = tab)} />
			{/if}

			{#if currentTab === 'posts'}
				<div class="sort-bar">
					<SortSelect
						bind:value={postsFeed.sortMode}
						onChange={handleSortChange}
						options={[
							{ value: 'chrono', label: t('feed.profilePage.sortRecent') },
							{ value: 'popular', label: t('feed.profilePage.sortPopular') },
							{ value: 'oldest', label: t('feed.profilePage.sortOldest') }
						]}
					/>
				</div>

				<PostGrid
					posts={postsFeed.posts}
					username={data.profile.username || undefined}
					sortMode={postsFeed.sortMode}
					hasMore={postsFeed.hasMore}
					isLoadingMore={postsFeed.isLoadingMore}
					onLoadMore={postsFeed.loadMore}
				/>
			{:else}
				<div class="sort-bar">
					<SortSelect
						bind:value={likesFeed.sortMode}
						onChange={handleSortChange}
						options={[
							{ value: 'chrono', label: t('feed.profilePage.sortRecent') },
							{ value: 'popular', label: t('feed.profilePage.sortPopular') },
							{ value: 'oldest', label: t('feed.profilePage.sortOldest') }
						]}
					/>
				</div>

				<PostGrid
					posts={likesFeed.posts}
					username={data.profile.username || undefined}
					feedUrlBase="coeurs"
					sortMode={likesFeed.sortMode}
					hasMore={likesFeed.hasMore}
					isLoadingMore={likesFeed.isLoadingMore}
					onLoadMore={likesFeed.loadMore}
				/>
			{/if}
		{/if}
	{/if}

	{#if isStoryViewerOpen && storyBundle}
		<StoryViewerModal
			bundles={[storyBundle]}
			initialStoryIndex={0}
			currentUserId={data.sessionUser?.id}
			isOpen={isStoryViewerOpen}
			onClose={() => (isStoryViewerOpen = false)}
			onStoryViewed={handleStoryViewed}
			onStoryDeleted={handleStoryDeleted}
			onStoryUpdated={handleStoryUpdated}
			onStoryLiked={handleStoryLiked}
		/>
	{/if}
</div>

<style>
	.sort-bar {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		padding: 8px 16px;
		gap: 8px;
	}
	.profile-page {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		flex: 1;
		padding-bottom: calc(var(--nav-height, 60px) + env(safe-area-inset-bottom) + 20px);
	}
	.migrated-account-banner {
		margin: 0 16px 12px;
		padding: 12px 16px;
		border-radius: 10px;
		background: var(--bg-surface);
		border: 1px solid var(--accent);
		font-size: 0.9rem;
		color: var(--text-primary);
	}

	.migrated-account-banner a {
		color: var(--accent-hover, var(--accent));
		font-weight: 700;
		text-decoration: underline;
	}

	.private-profile-gate {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding: 56px 24px;
		gap: 10px;
		color: var(--text-default);
	}
	.private-profile-gate.compact {
		padding: 40px 24px;
		border-top: 1px solid var(--border-color);
	}
	.private-lock-icon {
		width: 56px;
		height: 56px;
		border-radius: 50%;
		background: var(--bg-default);
		color: var(--text-muted);
		display: flex;
		align-items: center;
		justify-content: center;
		margin-bottom: 4px;
	}
	.private-profile-gate h2 {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
	}
	.private-profile-gate p {
		margin: 0;
		font-size: 0.92rem;
		color: var(--text-muted);
		max-width: 340px;
		line-height: 1.45;
	}
	.btn-login-gate {
		margin-top: 8px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 10px 20px;
		border-radius: var(--radius-full);
		background: var(--accent);
		color: var(--text-on-accent);
		text-decoration: none;
		font-weight: 600;
		font-size: 0.9rem;
	}
</style>
