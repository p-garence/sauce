<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import StoryViewerModal from '#lib/components/stories/StoryViewerModal.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let isViewerOpen = $state(true);

	function handleClose() {
		isViewerOpen = false;
		const hasNavigated =
			typeof sessionStorage !== 'undefined' && sessionStorage.getItem('app_navigated') === 'true';

		if (hasNavigated) {
			window.history.back();
		} else {
			goto(resolve('flux'), { replace: true });
		}
	}
</script>

{#if data.isAvailable && data.bundle}
	<StoryViewerModal
		bundles={[data.bundle]}
		initialAuthorIndex={0}
		initialStoryIndex={data.initialStoryIndex}
		currentUserId={data.currentUserId}
		isOpen={isViewerOpen}
		onClose={handleClose}
	/>
{:else}
	<div class="story-unavailable-page">
		<div class="card">
			<span class="icon">⌛</span>
			<h2>{t('publish.stories.unavailableTitle')}</h2>

			<p>
				{data.message || t('publish.stories.unavailableFallback')}
			</p>

			<a href={resolve('flux')} class="btn-home">{t('publish.single.backToFeed')}</a>
		</div>
	</div>
{/if}

<style>
	.story-unavailable-page {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 80vh;
		padding: 20px;
	}

	.card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-xl);
		padding: 32px 24px;
		max-width: 420px;
		width: 100%;
		text-align: center;
		box-shadow: var(--shadow-md);
	}

	.icon {
		font-size: 3rem;
		display: block;
		margin-bottom: 12px;
	}

	h2 {
		font-size: 1.3rem;
		font-weight: 700;
		color: var(--text-primary);
		margin: 0 0 8px;
	}

	p {
		font-size: 0.95rem;
		color: var(--text-muted);
		margin: 0 0 24px;
		line-height: 1.4;
	}

	.btn-home {
		display: inline-block;
		background: var(--bg-inverted);
		color: var(--text-on-inverted);
		padding: 10px 20px;
		border-radius: var(--radius-md);
		text-decoration: none;
		font-weight: 600;
		font-size: 0.95rem;
		transition: background-color 0.2s;
	}

	.btn-home:hover {
		background: #1e293b;
	}
</style>
