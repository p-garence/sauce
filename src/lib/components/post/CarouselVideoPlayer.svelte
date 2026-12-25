<!--
  @component CarouselVideoPlayer
  @domain post
  @description Lecteur vidéo minimaliste et discret pour le carrousel de publications (sans contrôles natifs du navigateur).
  @responsibilities
  - Lancer/mettre en pause automatiquement la vidéo selon sa visibilité dans le viewport (IntersectionObserver).
  - Permettre lecture/pause au clic, contrôle du son discret (mute/unmute) et barre de progression fine cliquable.
  - Rester compatible avec DoubleTapDetector (ne bloque pas le double-tap sur la zone vidéo).
-->
<script lang="ts">
	import { t } from '#lib/i18n/index.ts';
	import {
		detectVideoHasAudio,
		videoSoundState
	} from '#lib/client/stores/videoSoundState.svelte.ts';

	interface Props {
		src: string;
		poster?: string;
		hasAudio?: boolean;
	}

	let { src, poster = undefined, hasAudio = undefined }: Props = $props();

	let videoEl = $state<HTMLVideoElement | null>(null);
	let isPaused = $state(true);
	let isMuted = $derived(videoSoundState.muted);
	let detectedHasAudio = $state<boolean | null>(null);
	let userPausedManually = $state(false);
	let currentTime = $state(0);
	let duration = $state(0);
	let isHoveringBar = $state(false);

	let showMuteButton = $derived(hasAudio !== false && detectedHasAudio !== false);
	let progressPercent = $derived(duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0);

	$effect(() => {
		// Réinitialise la détection audio lorsque la source vidéo change
		void src;
		detectedHasAudio = null;
	});

	function probeAudioTrack() {
		if (hasAudio === false || detectedHasAudio === true) return;
		const detected = detectVideoHasAudio(videoEl);
		if (detected !== null) {
			detectedHasAudio = detected;
		}
	}

	$effect(() => {
		if (videoEl) {
			videoEl.muted = isMuted;
		}
	});

	function formatTime(seconds: number): string {
		if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
		const mins = Math.floor(seconds / 60);
		const secs = Math.floor(seconds % 60);
		return `${mins}:${secs.toString().padStart(2, '0')}`;
	}

	function playWithAutoplayFallback(node: HTMLVideoElement) {
		node.muted = videoSoundState.muted;
		node.play().catch(() => {
			// Si le navigateur bloque l'autoplay sonore avant toute interaction utilisateur,
			// on relance silencieusement en muet sans écraser la préférence sauvegardée.
			if (!node.muted) {
				node.muted = true;
				node.play().catch(() => {});
			}
		});
	}

	function videoObserver(node: HTMLVideoElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						if (!userPausedManually) {
							playWithAutoplayFallback(node);
						}
					} else {
						node.pause();
						userPausedManually = false;
					}
				}
			},
			{ threshold: 0.5 }
		);

		observer.observe(node);
		return () => {
			observer.disconnect();
		};
	}

	function togglePlay() {
		if (!videoEl) return;
		if (videoEl.paused) {
			userPausedManually = false;
			videoEl.muted = videoSoundState.muted;
			videoEl.play().catch(() => {});
		} else {
			userPausedManually = true;
			videoEl.pause();
		}
	}

	function toggleMute(e: MouseEvent) {
		e.stopPropagation();
		if (!videoEl) return;
		const nextMuted = videoSoundState.toggle();
		videoEl.muted = nextMuted;
	}

	function restartVideo(e: MouseEvent) {
		e.stopPropagation();
		if (!videoEl) return;
		videoEl.currentTime = 0;
		currentTime = 0;
	}

	function handleSeek(e: MouseEvent) {
		e.stopPropagation();
		if (!videoEl || !duration) return;
		const bar = e.currentTarget as HTMLElement;
		const rect = bar.getBoundingClientRect();
		const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
		videoEl.currentTime = ratio * duration;
		currentTime = videoEl.currentTime;
	}
</script>

<div
	class={['custom-video-player', { 'is-paused': isPaused }]}
	role="presentation"
	onclick={togglePlay}
>
	<video
		bind:this={videoEl}
		{src}
		{poster}
		loop
		muted={isMuted}
		playsinline
		preload={poster ? 'none' : 'metadata'}
		{@attach videoObserver}
		onplay={() => (isPaused = false)}
		onpause={() => (isPaused = true)}
		ontimeupdate={() => {
			if (videoEl) currentTime = videoEl.currentTime;
			probeAudioTrack();
		}}
		onloadeddata={() => {
			probeAudioTrack();
		}}
		onloadedmetadata={() => {
			if (videoEl) duration = videoEl.duration || 0;
		}}
	></video>

	{#if isPaused}
		<div class="center-play-indicator" aria-hidden="true">
			<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
				<path
					d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11.02-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14Z"
				/>
			</svg>
		</div>
	{/if}

	<div class="bottom-overlay">
		<div class="controls-row">
			<span class={['time-pill', { visible: isPaused || isHoveringBar }]}>
				{formatTime(currentTime)}{duration > 0 ? ` / ${formatTime(duration)}` : ''}
			</span>

			<div class="right-controls">
				<button
					type="button"
					class="mute-btn"
					onclick={restartVideo}
					aria-label={t('feed.carousel.restartVideo')}
					title={t('feed.carousel.restartVideo')}
				>
					<svg
						width="15"
						height="15"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
						<path d="M3 3v5h5" />
					</svg>
				</button>

				{#if showMuteButton}
					<button
						type="button"
						class="mute-btn"
						onclick={toggleMute}
						aria-label={isMuted ? t('publish.slide.unmuteAria') : t('publish.slide.muteAria')}
						title={isMuted ? t('publish.slide.unmuteAria') : t('publish.slide.muteAria')}
					>
						{#if isMuted}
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
				{/if}
			</div>
		</div>

		<div
			class="progress-hitarea"
			role="slider"
			tabindex="0"
			aria-label={t('feed.carousel.videoProgressAria')}
			aria-valuemin={0}
			aria-valuemax={Math.round(duration)}
			aria-valuenow={Math.round(currentTime)}
			onclick={handleSeek}
			onmouseenter={() => (isHoveringBar = true)}
			onmouseleave={() => (isHoveringBar = false)}
			onkeydown={(e) => {
				if (!videoEl || !duration) return;
				if (e.key === 'ArrowRight') {
					e.stopPropagation();
					videoEl.currentTime = Math.min(duration, videoEl.currentTime + 5);
				} else if (e.key === 'ArrowLeft') {
					e.stopPropagation();
					videoEl.currentTime = Math.max(0, videoEl.currentTime - 5);
				}
			}}
		>
			<div class="progress-track">
				<div class="progress-fill" style="width: {progressPercent}%"></div>
			</div>
		</div>
	</div>
</div>

<style>
	.custom-video-player {
		position: relative;
		width: 100%;
		height: 100%;
		background: #000;
		cursor: pointer;
		overflow: hidden;
		-webkit-tap-highlight-color: transparent;
	}

	video {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}

	.center-play-indicator {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 56px;
		height: 56px;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		color: var(--text-on-accent);
		display: flex;
		align-items: center;
		justify-content: center;
		padding-left: 3px;
		pointer-events: none;
		transition:
			transform 0.15s ease,
			opacity 0.15s ease;
	}

	.bottom-overlay {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		padding: 16px 12px 0;
		background: linear-gradient(to top, rgba(0, 0, 0, 0.45) 0%, transparent 100%);
		display: flex;
		flex-direction: column;
		gap: 6px;
		pointer-events: none;
	}

	.controls-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 2px;
	}

	.right-controls {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.time-pill {
		font-size: 0.72rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: rgba(255, 255, 255, 0.92);
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(6px);
		-webkit-backdrop-filter: blur(6px);
		padding: 3px 8px;
		border-radius: var(--radius-full);
		opacity: 0;
		transition: opacity 0.2s ease;
	}

	.time-pill.visible,
	.custom-video-player:hover .time-pill {
		opacity: 1;
	}

	.mute-btn {
		pointer-events: auto;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		border: none;
		background: rgba(0, 0, 0, 0.48);
		backdrop-filter: blur(6px);
		-webkit-backdrop-filter: blur(6px);
		color: var(--text-on-accent);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			transform 0.12s ease;
	}

	.mute-btn:hover {
		background: rgba(0, 0, 0, 0.7);
	}

	.mute-btn:active {
		transform: scale(0.92);
	}

	.progress-hitarea {
		pointer-events: auto;
		margin: 0 -12px;
		padding: 8px 0 0;
		cursor: pointer;
	}

	.progress-track {
		width: 100%;
		height: 3px;
		background: rgba(255, 255, 255, 0.28);
		overflow: hidden;
		transition: height 0.15s ease;
	}

	.progress-hitarea:hover .progress-track {
		height: 6px;
	}

	.progress-fill {
		height: 100%;
		background: var(--bg-surface);
		transition: width 0.1s linear;
	}
</style>
