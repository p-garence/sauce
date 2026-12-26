<script lang="ts">
	import { resolve } from '$app/paths';
	import { togglePostHide } from '#lib/client/api/postActions.ts';
	import { getEffectiveHidden } from '#lib/client/stores/postState.svelte.ts';
	import type { PostData } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import RichContent from '#lib/components/ui/RichContent.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		posts = [],
		username,
		feedUrlBase = 'posts',
		sortMode,
		hasMore = false,
		isLoadingMore = false,
		onLoadMore = undefined
	}: {
		posts: PostData[];
		username?: string;
		feedUrlBase?: string;
		sortMode?: string;
		hasMore?: boolean;
		isLoadingMore?: boolean;
		onLoadMore?: () => void;
	} = $props();

	let failedPosters = $state<Record<string, boolean>>({});

	function withFirstFrameFragment(url: string | undefined): string {
		if (!url) return '';
		return url.includes('#') ? url : `${url}#t=0.001`;
	}

	// Construction propre et native de l'URL
	function getPostUrl(postId: string) {
		if (!username) {
			return resolve(`post/${postId}`);
		}

		const basePath = resolve(`profil/${username}/${feedUrlBase}`);
		const query = sortMode
			? `sort=${encodeURIComponent(sortMode)}&post=${encodeURIComponent(postId)}`
			: `post=${encodeURIComponent(postId)}`;

		return `${basePath}?${query}#post-${postId}`;
	}
</script>

<!--
  @component PostGrid
  @domain post
  @description Grille de miniatures carrées de publications pour les profils et la recherche.
-->

<div class="post-grid-wrapper">
	<div class="post-grid">
		{#each posts as post (post.id)}
			{const isHidden = $derived(getEffectiveHidden(post))}

			{#if isHidden}
				<div class="grid-item hidden-grid-item">
					<div class="hidden-grid-content">
						<span>{t('feed.grid.hidden')}</span>
						<button class="btn-undo-grid" onclick={() => togglePostHide(post, false)}>
							{t('common.actions.cancel')}
						</button>
					</div>
				</div>
			{:else}
				{const mediaList = $derived(post.mediaUrls || [])}
				{const firstMedia = $derived(mediaList[0])}
				{const isPureText = $derived(mediaList.length === 1 && firstMedia?.type === 'text')}
				{const hasVideo = $derived(
					post.postType === 'video' ||
						mediaList.some(
							(m) => m.type === 'video' || /\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(m.content || '')
						)
				)}
				{const isFirstVideo = $derived(
					firstMedia?.type === 'video' ||
						/\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(firstMedia?.content || '')
				)}
				{const isCarousel = $derived(mediaList.length > 1)}
				{const videoPoster = $derived(
					firstMedia?.poster ||
						(firstMedia?.content
							? firstMedia.content.replace(/\.(mp4|webm|mov|m4v|ogg)(\?|$)/i, '_poster.webp$2')
							: '')
				)}

				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a href={getPostUrl(post.id)} class="grid-item">
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{#if isPureText && firstMedia}
						<div class="grid-text-preview">
							<p><RichContent content={firstMedia.content} clickable={false} /></p>
						</div>
					{:else if firstMedia}
						{#if isFirstVideo}
							{#if videoPoster && !failedPosters[post.id]}
								<img
									src={videoPoster}
									alt={t('feed.grid.videoPreviewAlt')}
									loading="lazy"
									decoding="async"
									onerror={() => (failedPosters[post.id] = true)}
								/>
							{:else}
								<video
									src={withFirstFrameFragment(firstMedia.content)}
									muted
									playsinline
									preload="metadata"
								></video>
							{/if}
						{:else if firstMedia.type === 'image' || (!firstMedia.type && firstMedia.content)}
							<img
								src={firstMedia.content}
								alt={t('feed.grid.postPreviewAlt')}
								loading="lazy"
								decoding="async"
							/>
						{:else}
							<div class="grid-text-preview">
								<p>
									<RichContent
										content={firstMedia.content?.substring(0, 30) + '...'}
										clickable={false}
									/>
								</p>
							</div>
						{/if}

						{#if hasVideo}
							<span
								class={['media-icon', { shifted: isCarousel }]}
								title={t('feed.grid.videoBadgeTitle')}
							>
								<Icon name="media.video" size={13} color="white" />
							</span>
						{/if}
						{#if isCarousel}
							<span class="carousel-icon" title={t('feed.grid.carouselBadgeTitle')}>
								<Icon name="media.carousel" size={13} color="white" />
							</span>
						{/if}
					{:else if post.content}
						<div class="grid-text-preview">
							<p><RichContent content={post.content} clickable={false} /></p>
						</div>
					{:else}
						<div class="grid-text-preview"><p></p></div>
					{/if}
				</a>
			{/if}
		{/each}
	</div>

	{#if posts.length === 0}
		<div class="empty-state">
			<p>{t('feed.grid.empty')}</p>
		</div>
	{/if}

	{#if hasMore && onLoadMore}
		<button class="load-more-btn" onclick={onLoadMore} disabled={isLoadingMore}>
			{isLoadingMore ? t('common.status.loading') : t('feed.grid.seeMore')}
		</button>
	{/if}
</div>

<style>
	.post-grid-wrapper {
		display: flex;
		flex-direction: column;
		width: 100%;
	}
	.post-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 2px;
	}
	.grid-item {
		aspect-ratio: 1 / 1;
		background: var(--bg-subtle);
		position: relative;
		overflow: hidden;
		display: block;
		text-decoration: none;
		color: inherit;
	}
	.grid-item img,
	.grid-item video {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.grid-text-preview {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 10px;
		text-align: center;
		font-size: 0.8rem;
		background: var(--bg-subtle);
		color: var(--text-primary);
		border: 1px solid var(--border-subtle);
		box-sizing: border-box;
	}
	.grid-text-preview p {
		margin: 0;
		word-break: break-word;
	}
	.media-icon,
	.carousel-icon {
		position: absolute;
		top: 6px;
		background: rgba(0, 0, 0, 0.65);
		color: var(--text-on-accent);
		border-radius: var(--radius-sm);
		padding: 3px 5px;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2;
		backdrop-filter: blur(4px);
		box-shadow: var(--shadow-sm);
		line-height: 1;
	}
	.carousel-icon {
		right: 6px;
	}
	.media-icon {
		right: 6px;
	}
	.media-icon.shifted {
		right: 32px;
	}
	.hidden-grid-item {
		background: #111;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.hidden-grid-content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		color: var(--text-on-accent);
		font-weight: bold;
		font-size: 0.9rem;
	}
	.btn-undo-grid {
		background: rgba(255, 255, 255, 0.2);
		border: none;
		color: var(--text-on-accent);
		padding: 4px 12px;
		border-radius: var(--radius-lg);
		font-size: 0.75rem;
		cursor: pointer;
		transition: background 0.2s;
	}
	.btn-undo-grid:hover {
		background: rgba(255, 255, 255, 0.4);
	}

	/* 👇 CSS DU BOUTON VOIR PLUS */
	.load-more-btn {
		width: 100%;
		background: none;
		border: none;
		padding: 16px;
		font-weight: 600;
		color: var(--primary);
		cursor: pointer;
		transition: color 0.2s;
		margin-top: 8px;
	}
	.load-more-btn:disabled {
		color: var(--text-faint);
		cursor: wait;
	}
	.load-more-btn:hover:not(:disabled) {
		color: var(--accent-hover);
	}
</style>
