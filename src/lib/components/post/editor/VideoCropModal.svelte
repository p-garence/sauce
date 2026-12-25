<!--
  @component VideoCropModal
  @domain post
  @description Modale interactive de recadrage spatial (4:5) et de découpe temporelle (début / fin) pour les vidéos avant publication.
  @responsibilities
  - Afficher la vidéo avec contrôles de lecture (play/pause, muet) bouclant sur l'extrait sélectionné.
  - Permettre le déplacement et le redimensionnement du cadre de recadrage verrouillé au ratio 4:5 via Pointer Events (souris et tactile).
  - Permettre de définir les bornes temporelles de début et de fin (trim) avec scrubbing instantané sur la frame exacte.
  - Retourner des coordonnées normalisées [0..1] (VideoCropRect) et la plage temporelle en secondes (VideoTrimRange).
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { VideoCropRect, VideoTrimRange } from '#lib/types/index.ts';
	import {
		clamp,
		computeCentered45Crop,
		computeDraggedCropRect,
		computeEvenOutputPixels,
		computeFittedVideoBox,
		formatVideoTime as formatTime,
		FULL_CROP,
		FULL_FRAME_EPSILON,
		FULL_TRIM_EPSILON,
		MIN_TRIM_DURATION,
		type CropDragMode,
		type TrimDragMode
	} from './videoCropMath';

	export interface VideoEditResult {
		crop: VideoCropRect | null;
		trim: VideoTrimRange | null;
		muted: boolean;
	}

	interface Props {
		open: boolean;
		videoUrl: string;
		initialCrop?: VideoCropRect | null;
		initialTrim?: VideoTrimRange | null;
		initialMuted?: boolean;
		onCancel: () => void;
		onApply: (result: VideoEditResult) => void;
	}

	let {
		open,
		videoUrl,
		initialCrop = null,
		initialTrim = null,
		initialMuted = false,
		onCancel,
		onApply
	}: Props = $props();

	let videoEl = $state<HTMLVideoElement | null>(null);
	let trimTrackEl = $state<HTMLDivElement | null>(null);
	let stageW = $state(0);
	let stageH = $state(0);
	let naturalW = $state(0);
	let naturalH = $state(0);

	let crop = $state<VideoCropRect>({ ...FULL_CROP });
	let hasInitializedCrop = $state(false);

	let isPlaying = $state(false);
	let isMuted = $state(false);
	let currentTime = $state(0);
	let duration = $state(0);
	let trimStart = $state(0);
	let trimEnd = $state(0);

	// État du geste Pointer Events sur le cadre de recadrage
	let cropDragState = $state<{
		mode: CropDragMode;
		pointerId: number;
		startClientX: number;
		startClientY: number;
		startCrop: VideoCropRect;
	} | null>(null);

	// État du geste Pointer Events sur la barre de trim
	let trimDragState = $state<{
		mode: TrimDragMode;
		pointerId: number;
	} | null>(null);

	let videoAspect = $derived(naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 16 / 9);
	let effectiveMinTrim = $derived(duration > 0 ? Math.min(MIN_TRIM_DURATION, duration) : 0);

	// Calcule la taille exacte en pixels de la vidéo dans la zone d'aperçu (hors padding, sans marges noires)
	let fittedBox = $derived(computeFittedVideoBox(stageW, stageH, videoAspect));
	let outputPixels = $derived(computeEvenOutputPixels(naturalW, naturalH, crop));

	let isFullFrame = $derived(
		crop.x <= FULL_FRAME_EPSILON &&
			crop.y <= FULL_FRAME_EPSILON &&
			crop.width >= 1 - FULL_FRAME_EPSILON &&
			crop.height >= 1 - FULL_FRAME_EPSILON
	);

	let isFullTrim = $derived(
		duration <= 0 ||
			(trimStart <= FULL_TRIM_EPSILON && trimEnd >= Math.max(0, duration - FULL_TRIM_EPSILON))
	);

	let trimDuration = $derived(Math.max(0, trimEnd - trimStart));
	let startPercent = $derived(duration > 0 ? clamp((trimStart / duration) * 100, 0, 100) : 0);
	let endPercent = $derived(duration > 0 ? clamp((trimEnd / duration) * 100, 0, 100) : 100);
	let playheadPercent = $derived(
		duration > 0 ? clamp((currentTime / duration) * 100, startPercent, endPercent) : 0
	);

	// Réinitialise l'état local uniquement à l'ouverture ou au changement de vidéo
	$effect(() => {
		const isOpen = open;
		const url = videoUrl;
		void url;

		if (!isOpen) return;

		untrack(() => {
			cropDragState = null;
			trimDragState = null;
			isPlaying = false;
			isMuted = Boolean(initialMuted);
			naturalW = 0;
			naturalH = 0;
			duration = 0;
			currentTime = 0;
			trimStart = 0;
			trimEnd = 0;

			if (initialCrop) {
				crop = { ...initialCrop };
				hasInitializedCrop = true;
			} else {
				crop = computeCentered45Crop(16 / 9);
				hasInitializedCrop = false;
			}

			if (videoEl && videoEl.readyState >= 1) {
				handleLoadedMetadata();
			}
		});
	});

	function applyInitialTrim(videoDuration: number) {
		const minGap = Math.min(MIN_TRIM_DURATION, videoDuration);
		if (initialTrim) {
			const nextStart = clamp(initialTrim.start, 0, Math.max(0, videoDuration - minGap));
			const nextEnd = clamp(initialTrim.end, nextStart + minGap, videoDuration);
			trimStart = nextStart;
			trimEnd = nextEnd;
			currentTime = nextStart;
			if (videoEl) videoEl.currentTime = nextStart;
		} else {
			trimStart = 0;
			trimEnd = videoDuration;
			currentTime = 0;
		}
	}

	function handleLoadedMetadata() {
		if (!videoEl) return;
		naturalW = videoEl.videoWidth || 1280;
		naturalH = videoEl.videoHeight || 720;
		const loadedDuration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
		duration = loadedDuration;
		videoEl.muted = isMuted;

		if (!hasInitializedCrop) {
			crop = computeCentered45Crop(naturalW / naturalH);
			hasInitializedCrop = true;
		}

		if (loadedDuration > 0) {
			applyInitialTrim(loadedDuration);
		}
	}

	function handleTimeUpdate() {
		if (!videoEl) return;
		const t = videoEl.currentTime;
		if (duration > 0 && trimEnd > trimStart && t >= trimEnd - 0.02) {
			videoEl.currentTime = trimStart;
			currentTime = trimStart;
			return;
		}
		currentTime = t;
	}

	function togglePlay() {
		if (!videoEl) return;
		if (videoEl.paused) {
			if (
				duration > 0 &&
				(videoEl.currentTime < trimStart || videoEl.currentTime >= trimEnd - 0.05)
			) {
				videoEl.currentTime = trimStart;
				currentTime = trimStart;
			}
			void videoEl.play().catch(() => {});
		} else {
			videoEl.pause();
		}
	}

	function toggleMute() {
		isMuted = !isMuted;
		if (videoEl) {
			videoEl.muted = isMuted;
		}
	}

	function resetAll() {
		crop = computeCentered45Crop(videoAspect);
		isMuted = false;
		if (videoEl) videoEl.muted = false;
		if (duration > 0) {
			trimStart = 0;
			trimEnd = duration;
			currentTime = 0;
			if (videoEl) videoEl.currentTime = 0;
		}
	}

	// --- Pointer Events : recadrage spatial 4:5 ---
	function startCropDrag(mode: CropDragMode, e: PointerEvent) {
		if (fittedBox.width <= 0 || fittedBox.height <= 0) return;
		e.preventDefault();
		e.stopPropagation();

		const target = e.currentTarget as HTMLElement;
		try {
			target.setPointerCapture(e.pointerId);
		} catch {
			// Ignorer si non capturable
		}

		cropDragState = {
			mode,
			pointerId: e.pointerId,
			startClientX: e.clientX,
			startClientY: e.clientY,
			startCrop: { ...crop }
		};
	}

	function onCropDragMove(e: PointerEvent) {
		if (!cropDragState || e.pointerId !== cropDragState.pointerId) return;
		if (fittedBox.width <= 0 || fittedBox.height <= 0) return;

		const dx = (e.clientX - cropDragState.startClientX) / fittedBox.width;
		const dy = (e.clientY - cropDragState.startClientY) / fittedBox.height;
		crop = computeDraggedCropRect(cropDragState.mode, cropDragState.startCrop, dx, dy, videoAspect);
	}

	function endCropDrag(e: PointerEvent) {
		if (!cropDragState || e.pointerId !== cropDragState.pointerId) return;
		const target = e.currentTarget as HTMLElement;
		if (target.hasPointerCapture?.(e.pointerId)) {
			try {
				target.releasePointerCapture(e.pointerId);
			} catch {
				// Ignorer
			}
		}
		cropDragState = null;
	}

	// --- Pointer Events : barre de trim temporel ---
	function clientXToTime(clientX: number): number {
		if (!trimTrackEl || duration <= 0) return 0;
		const rect = trimTrackEl.getBoundingClientRect();
		if (rect.width <= 0) return 0;
		const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
		return ratio * duration;
	}

	function updateTrimFromPointer(mode: TrimDragMode, clientX: number) {
		if (duration <= 0) return;
		const targetTime = clientXToTime(clientX);

		if (mode === 'start') {
			const nextStart = clamp(targetTime, 0, Math.max(0, trimEnd - effectiveMinTrim));
			trimStart = nextStart;
			currentTime = nextStart;
			if (videoEl) videoEl.currentTime = nextStart;
		} else if (mode === 'end') {
			const nextEnd = clamp(targetTime, Math.min(duration, trimStart + effectiveMinTrim), duration);
			trimEnd = nextEnd;
			currentTime = nextEnd;
			if (videoEl) videoEl.currentTime = nextEnd;
		} else {
			const nextPlayhead = clamp(targetTime, trimStart, trimEnd);
			currentTime = nextPlayhead;
			if (videoEl) videoEl.currentTime = nextPlayhead;
		}
	}

	function startTrimDrag(mode: TrimDragMode, e: PointerEvent) {
		if (duration <= 0) return;
		e.preventDefault();
		e.stopPropagation();

		const target = e.currentTarget as HTMLElement;
		try {
			target.setPointerCapture(e.pointerId);
		} catch {
			// Ignorer
		}

		trimDragState = { mode, pointerId: e.pointerId };
		updateTrimFromPointer(mode, e.clientX);
	}

	function onTrimDragMove(e: PointerEvent) {
		if (!trimDragState || e.pointerId !== trimDragState.pointerId) return;
		updateTrimFromPointer(trimDragState.mode, e.clientX);
	}

	function endTrimDrag(e: PointerEvent) {
		if (!trimDragState || e.pointerId !== trimDragState.pointerId) return;
		const target = e.currentTarget as HTMLElement;
		if (target.hasPointerCapture?.(e.pointerId)) {
			try {
				target.releasePointerCapture(e.pointerId);
			} catch {
				// Ignorer
			}
		}
		trimDragState = null;
	}

	function handleTrimHandleKeydown(mode: 'start' | 'end', e: KeyboardEvent) {
		if (duration <= 0) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const step = e.shiftKey ? 1 : 0.1;
		const delta = e.key === 'ArrowRight' ? step : -step;

		if (mode === 'start') {
			const nextStart = clamp(trimStart + delta, 0, Math.max(0, trimEnd - effectiveMinTrim));
			trimStart = nextStart;
			currentTime = nextStart;
			if (videoEl) videoEl.currentTime = nextStart;
		} else {
			const nextEnd = clamp(
				trimEnd + delta,
				Math.min(duration, trimStart + effectiveMinTrim),
				duration
			);
			trimEnd = nextEnd;
			currentTime = nextEnd;
			if (videoEl) videoEl.currentTime = nextEnd;
		}
	}

	function handleApply() {
		const finalCrop: VideoCropRect | null = isFullFrame
			? null
			: {
					x: Number(crop.x.toFixed(6)),
					y: Number(crop.y.toFixed(6)),
					width: Number(crop.width.toFixed(6)),
					height: Number(crop.height.toFixed(6))
				};

		const finalTrim: VideoTrimRange | null = isFullTrim
			? null
			: {
					start: Number(trimStart.toFixed(3)),
					end: Number(trimEnd.toFixed(3))
				};

		onApply({ crop: finalCrop, trim: finalTrim, muted: isMuted });
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			onCancel();
		}
	}
</script>

{#if open}
	<div
		class="video-crop-backdrop"
		role="dialog"
		aria-modal="true"
		aria-label={t('publish.videoCrop.dialogAria')}
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget) onCancel();
		}}
		onkeydown={handleKeydown}
	>
		<div class="video-crop-modal">
			<header class="modal-header">
				<button type="button" class="btn-header cancel" onclick={onCancel}>
					{t('common.actions.cancel')}
				</button>
				<div class="header-title-group">
					<h3>{t('publish.videoCrop.title')}</h3>
					<span class="dimensions-badge">
						{t('publish.videoCrop.format45')}{#if outputPixels}
							· {outputPixels.w} × {outputPixels.h} px{/if}
					</span>
				</div>
				<button type="button" class="btn-header apply" onclick={handleApply}>
					{t('publish.videoCrop.apply')}
				</button>
			</header>

			<div class="video-stage" bind:clientWidth={stageW} bind:clientHeight={stageH}>
				<div
					class="video-box"
					style={fittedBox.width > 0
						? `width: ${fittedBox.width}px; height: ${fittedBox.height}px;`
						: 'width: 100%; height: 100%;'}
				>
					<video
						bind:this={videoEl}
						src={videoUrl}
						muted={isMuted}
						loop
						playsinline
						preload="metadata"
						onloadedmetadata={handleLoadedMetadata}
						onplay={() => (isPlaying = true)}
						onpause={() => (isPlaying = false)}
						ontimeupdate={handleTimeUpdate}
					></video>

					<div
						class="crop-selection"
						style={`left: ${crop.x * 100}%; top: ${crop.y * 100}%; width: ${crop.width * 100}%; height: ${crop.height * 100}%;`}
						role="application"
						aria-label={t('publish.videoCrop.cropAreaAria')}
						onpointerdown={(e) => startCropDrag('move', e)}
						onpointermove={onCropDragMove}
						onpointerup={endCropDrag}
						onpointercancel={endCropDrag}
					>
						<div class="crop-grid" aria-hidden="true">
							<span class="grid-v grid-v-1"></span>
							<span class="grid-v grid-v-2"></span>
							<span class="grid-h grid-h-1"></span>
							<span class="grid-h grid-h-2"></span>
						</div>

						<button
							type="button"
							class="crop-handle handle-nw"
							aria-label={t('publish.videoCrop.resizeNwAria')}
							onpointerdown={(e) => startCropDrag('nw', e)}
							onpointermove={onCropDragMove}
							onpointerup={endCropDrag}
							onpointercancel={endCropDrag}
						></button>
						<button
							type="button"
							class="crop-handle handle-ne"
							aria-label={t('publish.videoCrop.resizeNeAria')}
							onpointerdown={(e) => startCropDrag('ne', e)}
							onpointermove={onCropDragMove}
							onpointerup={endCropDrag}
							onpointercancel={endCropDrag}
						></button>
						<button
							type="button"
							class="crop-handle handle-sw"
							aria-label={t('publish.videoCrop.resizeSwAria')}
							onpointerdown={(e) => startCropDrag('sw', e)}
							onpointermove={onCropDragMove}
							onpointerup={endCropDrag}
							onpointercancel={endCropDrag}
						></button>
						<button
							type="button"
							class="crop-handle handle-se"
							aria-label={t('publish.videoCrop.resizeSeAria')}
							onpointerdown={(e) => startCropDrag('se', e)}
							onpointermove={onCropDragMove}
							onpointerup={endCropDrag}
							onpointercancel={endCropDrag}
						></button>
					</div>
				</div>
			</div>

			<div class="controls-panel">
				<div class="playback-bar">
					<button
						type="button"
						class="btn-playback"
						onclick={togglePlay}
						aria-label={isPlaying
							? t('publish.slide.pauseVideoAria')
							: t('publish.slide.playVideoAria')}
					>
						{isPlaying ? '⏸' : '▶'}
					</button>

					<div
						class="trim-track"
						bind:this={trimTrackEl}
						role="presentation"
						onpointerdown={(e) => startTrimDrag('playhead', e)}
						onpointermove={onTrimDragMove}
						onpointerup={endTrimDrag}
						onpointercancel={endTrimDrag}
					>
						<div class="trim-excluded left" style={`width: ${startPercent}%;`}></div>
						<div
							class="trim-selected"
							style={`left: ${startPercent}%; width: ${Math.max(0, endPercent - startPercent)}%;`}
						></div>
						<div class="trim-excluded right" style={`width: ${100 - endPercent}%;`}></div>

						<div class="trim-playhead" style={`left: ${playheadPercent}%;`}></div>

						<button
							type="button"
							class="trim-handle start"
							style={`left: ${startPercent}%;`}
							role="slider"
							aria-label={t('publish.videoCrop.trimStartAria')}
							aria-valuemin={0}
							aria-valuemax={Number(Math.max(0, trimEnd - effectiveMinTrim).toFixed(1))}
							aria-valuenow={Number(trimStart.toFixed(1))}
							onpointerdown={(e) => startTrimDrag('start', e)}
							onpointermove={onTrimDragMove}
							onpointerup={endTrimDrag}
							onpointercancel={endTrimDrag}
							onkeydown={(e) => handleTrimHandleKeydown('start', e)}
						></button>

						<button
							type="button"
							class="trim-handle end"
							style={`left: ${endPercent}%;`}
							role="slider"
							aria-label={t('publish.videoCrop.trimEndAria')}
							aria-valuemin={Number(Math.min(duration, trimStart + effectiveMinTrim).toFixed(1))}
							aria-valuemax={Number(duration.toFixed(1))}
							aria-valuenow={Number(trimEnd.toFixed(1))}
							onpointerdown={(e) => startTrimDrag('end', e)}
							onpointermove={onTrimDragMove}
							onpointerup={endTrimDrag}
							onpointercancel={endTrimDrag}
							onkeydown={(e) => handleTrimHandleKeydown('end', e)}
						></button>
					</div>

					<button
						type="button"
						class={['btn-playback', { 'muted-active': isMuted }]}
						onclick={toggleMute}
						title={isMuted
							? t('publish.videoCrop.mutedOnPublishTitle')
							: t('publish.videoCrop.muteOnPublishTitle')}
						aria-label={isMuted ? t('publish.slide.unmuteAria') : t('publish.slide.muteAria')}
					>
						<Icon name="status.mute" size={16} />
						<span class="mute-state">
							{isMuted ? t('publish.videoCrop.mutedLabel') : t('publish.videoCrop.soundLabel')}
						</span>
					</button>
				</div>

				<div class="trim-meta-bar">
					<div class="trim-times">
						<span class="time-chip">
							{t('publish.videoCrop.startLabel')}
							<strong>{formatTime(trimStart, true)}</strong>
						</span>
						<span class="time-chip highlight">
							{t('publish.videoCrop.durationLabel')}
							<strong>{trimDuration.toFixed(1)} {t('publish.videoCrop.secondsUnit')}</strong>
						</span>
						<span class="time-chip">
							{t('publish.videoCrop.endLabel')}
							<strong>{formatTime(trimEnd, true)}</strong>
						</span>
					</div>

					<button type="button" class="btn-reset" onclick={resetAll}>
						{t('publish.videoCrop.reset')}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.video-crop-backdrop {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-modal) + 200);
		background: var(--bg-backdrop);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 12px;
		box-sizing: border-box;
	}

	.video-crop-modal {
		width: 100%;
		max-width: 760px;
		height: min(90vh, 760px);
		background: var(--bg-surface);
		color: var(--text-primary);
		border-radius: var(--radius-xl);
		border: 1px solid var(--border-default);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		box-shadow: var(--shadow-lg);
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border-default);
		background: var(--bg-surface);
		gap: 12px;
	}

	.header-title-group {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}

	.header-title-group h3 {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.dimensions-badge {
		font-size: 0.75rem;
		color: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}

	.btn-header {
		border: none;
		border-radius: var(--radius-md);
		padding: 8px 14px;
		font-size: 0.9rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.15s ease,
			opacity 0.15s ease;
	}

	.btn-header.cancel {
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.btn-header.cancel:hover {
		background: var(--bg-hover);
	}

	.btn-header.apply {
		background: var(--accent);
		color: var(--text-on-accent);
	}

	.btn-header.apply:hover {
		background: var(--accent-hover);
	}

	.video-stage {
		flex: 1;
		min-height: 220px;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		box-sizing: border-box;
		background: var(--bg-media-canvas);
		overflow: hidden;
		user-select: none;
	}

	.video-box {
		position: relative;
		flex-shrink: 0;
		overflow: hidden;
		background: #000;
		border-radius: var(--radius-xs);
	}

	.video-box video {
		width: 100%;
		height: 100%;
		object-fit: fill;
		display: block;
		pointer-events: none;
	}

	.crop-selection {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid #ffffff;
		box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.62);
		cursor: move;
		touch-action: none;
		z-index: 2;
	}

	.crop-grid {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.grid-v,
	.grid-h {
		position: absolute;
		background: rgba(255, 255, 255, 0.35);
	}

	.grid-v {
		top: 0;
		bottom: 0;
		width: 1px;
	}

	.grid-v-1 {
		left: 33.3333%;
	}

	.grid-v-2 {
		left: 66.6667%;
	}

	.grid-h {
		left: 0;
		right: 0;
		height: 1px;
	}

	.grid-h-1 {
		top: 33.3333%;
	}

	.grid-h-2 {
		top: 66.6667%;
	}

	.crop-handle {
		position: absolute;
		width: 28px;
		height: 28px;
		padding: 0;
		margin: 0;
		border: none;
		background: transparent;
		touch-action: none;
		z-index: 3;
	}

	.crop-handle::after {
		content: '';
		position: absolute;
		width: 14px;
		height: 14px;
		border-color: #ffffff;
		border-style: solid;
		border-width: 0;
		box-sizing: border-box;
	}

	.handle-nw {
		top: -12px;
		left: -12px;
		cursor: nwse-resize;
	}

	.handle-nw::after {
		top: 10px;
		left: 10px;
		border-top-width: 3px;
		border-left-width: 3px;
	}

	.handle-ne {
		top: -12px;
		right: -12px;
		cursor: nesw-resize;
	}

	.handle-ne::after {
		top: 10px;
		right: 10px;
		border-top-width: 3px;
		border-right-width: 3px;
	}

	.handle-sw {
		bottom: -12px;
		left: -12px;
		cursor: nesw-resize;
	}

	.handle-sw::after {
		bottom: 10px;
		left: 10px;
		border-bottom-width: 3px;
		border-left-width: 3px;
	}

	.handle-se {
		bottom: -12px;
		right: -12px;
		cursor: nwse-resize;
	}

	.handle-se::after {
		bottom: 10px;
		right: 10px;
		border-bottom-width: 3px;
		border-right-width: 3px;
	}

	.controls-panel {
		padding: 14px 16px 16px;
		background: var(--bg-surface);
		border-top: 1px solid var(--border-default);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.playback-bar {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.btn-playback {
		border: 1px solid var(--border-default);
		background: var(--bg-subtle);
		color: var(--text-primary);
		border-radius: var(--radius-md);
		padding: 6px 10px;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		font-size: 0.85rem;
		min-width: 36px;
		flex-shrink: 0;
	}

	.btn-playback:hover {
		background: var(--bg-hover);
	}

	.mute-state {
		font-size: 0.75rem;
		opacity: 0.85;
	}

	.trim-track {
		position: relative;
		flex: 1;
		height: 36px;
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		cursor: pointer;
		touch-action: none;
		user-select: none;
	}

	.trim-excluded {
		position: absolute;
		top: 0;
		bottom: 0;
		background: rgba(15, 23, 42, 0.25);
		pointer-events: none;
	}

	.trim-excluded.left {
		left: 0;
		border-radius: 8px 0 0 8px;
	}

	.trim-excluded.right {
		right: 0;
		border-radius: 0 8px 8px 0;
	}

	.trim-selected {
		position: absolute;
		top: 0;
		bottom: 0;
		background: var(--accent-soft);
		border-top: 2px solid var(--accent);
		border-bottom: 2px solid var(--accent);
		box-sizing: border-box;
		pointer-events: none;
	}

	.trim-playhead {
		position: absolute;
		top: 2px;
		bottom: 2px;
		width: 2px;
		background: var(--text-primary);
		transform: translateX(-50%);
		pointer-events: none;
		z-index: 2;
	}

	.trim-handle {
		position: absolute;
		top: -2px;
		bottom: -2px;
		width: 16px;
		padding: 0;
		border: 2px solid var(--bg-surface);
		border-radius: var(--radius-sm);
		background: var(--accent);
		transform: translateX(-50%);
		cursor: ew-resize;
		touch-action: none;
		z-index: 3;
		box-shadow: var(--shadow-sm);
	}

	.trim-handle::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: 2px;
		height: 12px;
		background: var(--text-on-accent);
		transform: translate(-50%, -50%);
		border-radius: 1px;
	}

	.trim-meta-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}

	.trim-times {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.time-chip {
		font-size: 0.8rem;
		color: var(--text-secondary);
		background: var(--bg-subtle);
		padding: 4px 10px;
		border-radius: var(--radius-full);
		font-variant-numeric: tabular-nums;
	}

	.time-chip.highlight {
		background: var(--accent-soft);
		color: var(--accent-text);
		font-weight: 600;
	}

	.btn-reset {
		border: 1px solid var(--border-strong);
		background: transparent;
		color: var(--text-secondary);
		border-radius: var(--radius-md);
		padding: 6px 12px;
		font-size: 0.82rem;
		cursor: pointer;
	}

	.btn-reset:hover {
		background: var(--bg-subtle);
	}

	@media (max-width: 640px) {
		.video-crop-backdrop {
			padding: 0;
		}

		.video-crop-modal {
			height: 100dvh;
			max-width: 100%;
			border-radius: 0;
			border: none;
		}
	}
</style>
