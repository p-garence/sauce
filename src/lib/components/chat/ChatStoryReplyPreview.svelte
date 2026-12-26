<script lang="ts">
	/**
	 * @component ChatStoryReplyPreview
	 * @domain chat
	 * @description Vignette cliquable d'une réponse à une story dans une bulle de chat.
	 */

	import type { StoryReplyData } from '#lib/stories.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		story: StoryReplyData;
		isSent: boolean;
		onOpen: (story: StoryReplyData) => void;
	}

	let { story, isSent, onOpen }: Props = $props();
</script>

<button
	type="button"
	class={['story-reply-preview', { sent: isSent, received: !isSent }]}
	onclick={() => onOpen(story)}
	title={t('chat.media.clickToViewStory')}
>
	<div class="story-preview-media">
		{#if story.mediaType === 'video'}
			<video src={story.mediaUrl} muted preload="metadata"></video>
			<span class="play-badge">▶</span>
		{:else}
			<img src={story.mediaUrl} alt="Story" />
		{/if}
	</div>
	<div class="story-preview-details">
		<span class="story-preview-title">
			<Icon name="media.camera" size={13} /> Story {story.authorUsername
				? `@${story.authorUsername}`
				: ''}
		</span>
		{#if story.caption}
			<span class="story-preview-caption">{story.caption}</span>
		{:else}
			<span class="story-preview-action">{t('chat.media.clickToViewStoryArrow')}</span>
		{/if}
	</div>
</button>

<style>
	.story-reply-preview {
		display: flex;
		align-items: center;
		gap: 10px;
		background: rgba(0, 0, 0, 0.12);
		border: 1px solid rgba(255, 255, 255, 0.25);
		border-radius: var(--radius-lg);
		padding: 6px 10px;
		margin-bottom: 8px;
		cursor: pointer;
		text-align: left;
		color: inherit;
		transition:
			background 0.15s,
			transform 0.1s;
		width: 100%;
		max-width: 280px;
	}

	.story-reply-preview.sent {
		background: rgba(255, 255, 255, 0.2);
		border-color: rgba(255, 255, 255, 0.35);
		color: var(--text-on-accent);
	}

	.story-reply-preview.received {
		background: rgba(0, 0, 0, 0.06);
		border-color: rgba(0, 0, 0, 0.12);
		color: var(--text-heading);
	}

	.story-reply-preview:hover {
		transform: scale(1.02);
		filter: brightness(1.05);
	}

	.story-preview-media {
		position: relative;
		width: 44px;
		height: 60px;
		border-radius: var(--radius-md);
		overflow: hidden;
		flex-shrink: 0;
		background: #000;
	}

	.story-preview-media img,
	.story-preview-media video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.play-badge {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.75rem;
		color: var(--text-on-accent);
		background: rgba(0, 0, 0, 0.35);
	}

	.story-preview-details {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.story-preview-title {
		font-size: 0.78rem;
		font-weight: 700;
		opacity: 0.95;
	}

	.story-preview-caption {
		font-size: 0.78rem;
		opacity: 0.85;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.story-preview-action {
		font-size: 0.74rem;
		opacity: 0.75;
		font-style: italic;
	}
</style>
