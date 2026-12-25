<script lang="ts">
	/**
	 * @component CarouselSlideEditor
	 * @domain post
	 * @description Éditeur et prévisualisation de la slide active d'une publication (panneau texte riche ou média photo/vidéo).
	 *
	 * @responsibilities
	 * - Afficher et permettre la saisie sur la slide texte courante (mentions, émojis, alignement).
	 * - Afficher le média (image ou vidéo) de la slide courante avec overlay d'actions (retouche / suppression).
	 * - Adapter le style selon que la publication est un simple texte ou un carrousel multimédia.
	 */

	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import MentionSuggestions from '#lib/components/ui/MentionSuggestions.svelte';
	import RichTextInput from '#lib/components/ui/RichTextInput.svelte';
	import TextAlignSelector from '#lib/components/ui/TextAlignSelector.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { EditorCarouselItem, EmojiItem } from '#lib/types/index.ts';

	interface Props {
		/** Slide actuellement active dans le carrousel */
		item: EditorCarouselItem;
		/** Vrai si le post est constitué d'un unique panneau texte */
		isSimpleText?: boolean;
		/** Callback pour supprimer ou retirer la slide active */
		onRemove?: () => void;
		/** Callback pour ouvrir l'éditeur de média sur cette slide */
		onEditMedia?: () => void;
	}

	let { item, isSimpleText = false, onRemove, onEditMedia }: Props = $props();

	let richInputRef = $state<RichTextInput | null>(null);
	let mentionRef: MentionSuggestions | undefined = $state();
	let previewVideoEl = $state<HTMLVideoElement | null>(null);
	let videoNaturalW = $state(16);
	let videoNaturalH = $state(9);
	let isPreviewMuted = $state(true);
	let isPreviewPaused = $state(false);

	let croppedAspectRatio = $derived.by(() => {
		if (!item.videoCrop || videoNaturalW <= 0 || videoNaturalH <= 0) return null;
		const w = videoNaturalW * item.videoCrop.width;
		const h = videoNaturalH * item.videoCrop.height;
		return h > 0 ? w / h : null;
	});

	let canEditMedia = $derived(
		Boolean(onEditMedia) && (item.type === 'image' || (item.type === 'video' && Boolean(item.file)))
	);

	function formatShortTime(seconds: number): string {
		const mins = Math.floor(seconds / 60);
		const secs = Math.floor(seconds % 60);
		return `${mins}:${secs.toString().padStart(2, '0')}`;
	}

	let videoEditBadge = $derived.by(() => {
		if (item.type !== 'video') return '';
		const parts: string[] = [];
		if (item.videoCrop) parts.push(t('publish.slide.cropped45Badge'));
		if (item.videoTrim) {
			parts.push(
				`${formatShortTime(item.videoTrim.start)} – ${formatShortTime(item.videoTrim.end)}`
			);
		}
		if (item.videoMuted) parts.push(t('publish.slide.mutedBadge'));
		return parts.join(' · ');
	});

	$effect(() => {
		if (item.type === 'video' && item.videoMuted) {
			isPreviewMuted = true;
			if (previewVideoEl) previewVideoEl.muted = true;
		}
	});

	function handleEmojiSelect(emoji: EmojiItem) {
		richInputRef?.insertEmoji(emoji);
	}

	function handleVideoMetadata(e: Event) {
		const el = e.currentTarget as HTMLVideoElement;
		if (el.videoWidth > 0 && el.videoHeight > 0) {
			videoNaturalW = el.videoWidth;
			videoNaturalH = el.videoHeight;
		}
		if (item.videoTrim && item.videoTrim.start > 0) {
			el.currentTime = item.videoTrim.start;
		}
		isPreviewPaused = el.paused;
	}

	function handleVideoTimeUpdate(e: Event) {
		const trim = item.videoTrim;
		if (!trim) return;
		const el = e.currentTarget as HTMLVideoElement;
		if (el.currentTime >= trim.end - 0.03) {
			el.currentTime = trim.start;
		}
	}

	function toggleCroppedVideoPlayback(e?: Event) {
		e?.stopPropagation();
		if (!previewVideoEl) return;
		if (previewVideoEl.paused) {
			if (previewVideoEl.readyState === 0) {
				previewVideoEl.load();
			}
			if (
				item.videoTrim &&
				(previewVideoEl.currentTime < item.videoTrim.start ||
					previewVideoEl.currentTime >= item.videoTrim.end - 0.05)
			) {
				previewVideoEl.currentTime = item.videoTrim.start;
			}
			void previewVideoEl.play().catch(() => {
				isPreviewPaused = true;
			});
		} else {
			previewVideoEl.pause();
		}
	}

	function togglePreviewMute(e: MouseEvent) {
		e.stopPropagation();
		isPreviewMuted = !isPreviewMuted;
		if (item.type === 'video' && item.file) {
			item.videoMuted = isPreviewMuted;
		}
		if (previewVideoEl) {
			previewVideoEl.muted = isPreviewMuted;
		}
	}
</script>

<div class={['editor-container', { 'is-carousel': !isSimpleText }]}>
	{#if item.type === 'text'}
		<div class="text-slide-content-wrapper">
			<RichTextInput
				bind:this={richInputRef}
				bind:value={item.text}
				align={item.align || (isSimpleText ? 'left' : 'center')}
				placeholder={isSimpleText
					? t('publish.slide.simpleTextPlaceholder')
					: t('publish.slide.panelTextPlaceholder')}
				class="text-slide-input"
				onkeydown={(e) => {
					mentionRef?.handleKeydown(e);
				}}
			/>
		</div>

		<div class="text-slide-toolbar">
			<MentionSuggestions
				bind:this={mentionRef}
				bind:value={item.text}
				inputElement={richInputRef?.getElement()}
				placement="top"
			/>
			<EmojiButton onSelect={handleEmojiSelect} variant="inline" align="left" />
			<TextAlignSelector bind:align={item.align} />
		</div>

		{#if !(isSimpleText && !item.text) && onRemove}
			<button
				type="button"
				class="btn-remove"
				onclick={onRemove}
				aria-label={t('publish.slide.removePanelAria')}
			>
				<Icon name="action.close" size={16} />
			</button>
		{/if}
	{:else}
		<div class="media-slide">
			{#if item.isUploading}
				<div class="upload-loader">
					<Icon name="status.time" size={16} />
					{t('publish.slide.uploading')}
				</div>
			{/if}
			{#if item.type === 'video'}
				{#if item.videoCrop}
					<div
						class="video-crop-viewport"
						style={`aspect-ratio: ${croppedAspectRatio ?? 0.8}; --crop-x: ${item.videoCrop.x}; --crop-y: ${item.videoCrop.y}; --crop-w: ${item.videoCrop.width}; --crop-h: ${item.videoCrop.height};`}
						role="button"
						tabindex="0"
						aria-label={isPreviewPaused
							? t('publish.slide.playCroppedAria')
							: t('publish.slide.pauseCroppedAria')}
						onclick={toggleCroppedVideoPlayback}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								toggleCroppedVideoPlayback();
							}
						}}
					>
						<!-- svelte-ignore a11y_media_has_caption -->
						<video
							bind:this={previewVideoEl}
							bind:muted={isPreviewMuted}
							class="cropped-video"
							src={item.url}
							autoplay
							loop
							playsinline
							onloadedmetadata={handleVideoMetadata}
							ontimeupdate={handleVideoTimeUpdate}
							onplay={() => (isPreviewPaused = false)}
							onpause={() => (isPreviewPaused = true)}
						></video>

						{#if isPreviewPaused}
							<div class="preview-play-indicator" aria-hidden="true">
								<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
									<polygon points="6 4 20 12 6 20 6 4" />
								</svg>
							</div>
						{/if}
					</div>
					<div class="preview-video-controls">
						<button
							type="button"
							class="btn-preview-control"
							onclick={toggleCroppedVideoPlayback}
							aria-label={isPreviewPaused
								? t('publish.slide.playVideoAria')
								: t('publish.slide.pauseVideoAria')}
						>
							{#if isPreviewPaused}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
									<polygon points="6 4 20 12 6 20 6 4" />
								</svg>
							{:else}
								<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
									<rect x="6" y="4" width="4" height="16" rx="1" />
									<rect x="14" y="4" width="4" height="16" rx="1" />
								</svg>
							{/if}
						</button>
						<button
							type="button"
							class="btn-preview-control"
							onclick={togglePreviewMute}
							aria-label={isPreviewMuted
								? t('publish.slide.unmuteAria')
								: t('publish.slide.muteAria')}
						>
							{#if isPreviewMuted}
								<svg
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
								>
									<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
									<line x1="22" y1="9" x2="16" y2="15" />
									<line x1="16" y1="9" x2="22" y2="15" />
								</svg>
							{:else}
								<svg
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
								>
									<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
									<path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
									<path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
								</svg>
							{/if}
						</button>
					</div>
				{:else}
					<video
						src={item.url}
						controls
						autoplay
						muted
						loop
						playsinline
						onloadedmetadata={handleVideoMetadata}
						ontimeupdate={handleVideoTimeUpdate}
					></video>
				{/if}
				{#if videoEditBadge}
					<span class="crop-active-badge">{videoEditBadge}</span>
				{/if}
			{:else}
				<img src={item.url} alt={t('publish.slide.slidePreviewAlt')} />
			{/if}
		</div>

		<div class="media-overlay-actions">
			{#if canEditMedia && onEditMedia}
				<button type="button" class="btn-pill" onclick={onEditMedia}>
					<Icon name="action.edit" size={14} />
					{item.type === 'video'
						? t('publish.slide.cropTrimButton')
						: t('publish.slide.editButton')}
				</button>
			{/if}
			{#if onRemove}
				<button type="button" class="btn-pill danger" onclick={onRemove}>
					<Icon name="action.close" size={14} />
					{t('publish.slide.removeButton')}
				</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.editor-container {
		width: 100%;
		position: relative;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-default);
		display: flex;
		flex-direction: column;
	}

	.editor-container.is-carousel {
		width: 100%;
		aspect-ratio: 4 / 5;
		background: #000;
		overflow: hidden;
	}

	@media (min-width: 640px) {
		.editor-container.is-carousel {
			max-height: 65vh;
			max-width: calc(65vh * 4 / 5);
			margin-inline: auto;
		}
	}

	.text-slide-content-wrapper {
		width: 100%;
		display: flex;
		flex-direction: column;
	}

	.is-carousel .text-slide-content-wrapper {
		flex: 1;
		height: 100%;
		justify-content: center;
		padding: 24px 24px 64px 24px;
		box-sizing: border-box;
		overflow-y: auto;
	}

	:global(.text-slide-input) {
		width: 100%;
		min-height: 150px;
		padding: var(--space-6, 24px);
		border: none;
		background: transparent;
		font-size: 1.2rem;
		outline: none;
		font-family: inherit;
		box-sizing: border-box;
		color: var(--text-default);
		display: block;
	}

	:global(.is-carousel .text-slide-input) {
		width: 100%;
		min-height: auto;
		color: var(--text-on-accent);
		display: block;
		font-size: 1.5rem;
		padding: 0;
		box-sizing: border-box;
	}

	.media-slide {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}

	.media-slide img,
	.media-slide video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.video-crop-viewport {
		position: relative;
		overflow: hidden;
		max-width: 100%;
		max-height: 100%;
		width: auto;
		height: 100%;
		background: #000;
		cursor: pointer;
	}

	.media-slide video.cropped-video {
		position: absolute;
		width: calc(100% / var(--crop-w, 1));
		height: calc(100% / var(--crop-h, 1));
		left: calc(-100% * var(--crop-x, 0) / var(--crop-w, 1));
		top: calc(-100% * var(--crop-y, 0) / var(--crop-h, 1));
		max-width: none;
		max-height: none;
		object-fit: fill;
		pointer-events: none;
	}

	.preview-play-indicator {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 52px;
		height: 52px;
		border-radius: 50%;
		background: var(--bg-backdrop);
		backdrop-filter: blur(6px);
		color: var(--text-on-accent);
		display: flex;
		align-items: center;
		justify-content: center;
		padding-left: 3px;
		pointer-events: none;
		z-index: 4;
	}

	.crop-active-badge {
		position: absolute;
		bottom: 12px;
		left: 12px;
		padding: 4px 10px;
		border-radius: var(--radius-full);
		background: rgba(37, 99, 235, 0.85);
		color: var(--text-on-accent);
		font-size: 0.75rem;
		font-weight: 600;
		backdrop-filter: blur(4px);
		z-index: 10;
		pointer-events: none;
	}

	.preview-video-controls {
		position: absolute;
		bottom: 12px;
		right: 12px;
		display: flex;
		align-items: center;
		gap: 8px;
		z-index: 10;
	}

	.btn-preview-control {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: 1px solid rgba(255, 255, 255, 0.2);
		background: var(--bg-backdrop);
		color: var(--text-on-accent);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		backdrop-filter: blur(4px);
		transition: background 0.15s ease;
	}

	.btn-preview-control:hover {
		background: rgba(0, 0, 0, 0.85);
	}

	.upload-loader {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		background: var(--bg-backdrop);
		color: var(--text-on-accent);
		font-weight: bold;
		z-index: 2;
	}

	.btn-remove {
		position: absolute;
		top: 12px;
		right: 12px;
		background: var(--bg-backdrop);
		color: var(--text-on-accent);
		border: none;
		border-radius: 50%;
		width: 32px;
		height: 32px;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10;
		transition: background 0.15s ease;
	}

	.btn-remove:hover {
		background: rgba(0, 0, 0, 0.8);
	}

	.text-slide-toolbar {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 12px;
		padding: 8px 16px 12px 16px;
	}

	.is-carousel .text-slide-toolbar {
		position: absolute;
		bottom: 12px;
		left: 16px;
		right: 16px;
		padding: 0;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.is-carousel .text-slide-toolbar :global(.btn-emoji-trigger),
	.is-carousel .text-slide-toolbar :global(.btn-align-trigger) {
		color: rgba(255, 255, 255, 0.9);
		background: var(--bg-backdrop);
		border: 1px solid rgba(255, 255, 255, 0.25);
		border-radius: var(--radius-xl);
		padding: 6px 10px;
		height: 32px;
		backdrop-filter: blur(4px);
	}

	.is-carousel .text-slide-toolbar :global(.btn-emoji-trigger:hover),
	.is-carousel .text-slide-toolbar :global(.btn-align-trigger:hover) {
		color: var(--text-on-accent);
		background: rgba(0, 0, 0, 0.8);
	}

	.media-overlay-actions {
		position: absolute;
		top: 12px;
		right: 12px;
		display: flex;
		gap: 8px;
		z-index: 10;
	}

	.btn-pill {
		padding: 6px 12px;
		border-radius: 20px;
		background: var(--bg-backdrop);
		color: var(--text-on-accent);
		border: 1px solid rgba(255, 255, 255, 0.2);
		font-size: 0.85rem;
		cursor: pointer;
		backdrop-filter: blur(4px);
		transition: background 0.15s;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		line-height: 1;
	}

	.btn-pill:hover {
		background: rgba(0, 0, 0, 0.85);
	}

	.btn-pill.danger {
		background: rgba(220, 38, 38, 0.7);
	}

	.btn-pill.danger:hover {
		background: rgba(220, 38, 38, 0.9);
	}
</style>
