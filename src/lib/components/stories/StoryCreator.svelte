<script lang="ts">
	/**
	 * @component StoryCreator
	 * @domain stories
	 * @description Interface complète de création et publication d'une story (photo, vidéo, caméra en direct, durée et visibilité).
	 *
	 * @responsibilities
	 * - Capturer ou sélectionner un média (image/vidéo) via galerie ou caméra en direct.
	 * - Ouvrir l'éditeur de médias pour recadrer et retoucher avant publication.
	 * - Configurer la légende, la visibilité, la durée d'expiration et la sauvegarde automatique dans les archives.
	 * - Envoyer les données vers l'API `/api/stories`.
	 */

	import { onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { mediaEditor } from '#lib/client/stores/mediaEditorState.svelte.ts';
	import { startBackgroundStoryPublish } from '#lib/client/stores/backgroundPublish.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import RichTextInput from '#lib/components/ui/RichTextInput.svelte';
	import VisibilitySelect from '#lib/components/post/VisibilitySelect.svelte';
	import type { VideoEditResult } from '#lib/components/post/editor/VideoCropModal.svelte';

	let videoCropModalPromise: Promise<
		typeof import('#lib/components/post/editor/VideoCropModal.svelte')
	> | null = null;
	function loadVideoCropModal() {
		return (videoCropModalPromise ??= import('#lib/components/post/editor/VideoCropModal.svelte'));
	}
	import type {
		EmojiItem,
		PostVisibility,
		VideoCropRect,
		VideoTrimRange
	} from '#lib/types/index.ts';

	interface Props {
		/** Callback appelé après la publication réussie de la story */
		onPublished?: () => void;
	}

	let { onPublished }: Props = $props();
	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);
	let isOwnPrivateProfile = $derived(
		page.data.sessionUser?.profileVisibility?.isPublicProfile === false
	);

	let defaultStoryVisibility = $derived<PostVisibility>(
		!isPublicInstance
			? (page.data.instanceSettings?.privacySettings?.defaultStoryVisibility === 'public'
					? 'followers'
					: page.data.instanceSettings?.privacySettings?.defaultStoryVisibility) || 'followers'
			: page.data.instanceSettings?.privacySettings?.defaultStoryVisibility || 'public'
	);

	let defaultStoryHours = $derived(
		page.data.instanceSettings?.mediaSettings?.storyDurationHours || 24
	);

	let storyMedia = $state<{
		file: File;
		url: string;
		type: 'image' | 'video';
		videoCrop?: VideoCropRect | null;
		videoTrim?: VideoTrimRange | null;
		videoMuted?: boolean;
	} | null>(null);
	let videoCropModalOpen = $state(false);
	let pendingVideoDraft = $state<{
		file: File;
		url: string;
		crop: VideoCropRect | null;
		trim: VideoTrimRange | null;
		muted: boolean;
	} | null>(null);
	let storyCaption = $state('');
	let storyVisibility = $state<PostVisibility>(untrack(() => defaultStoryVisibility));
	$effect(() => {
		if (!isPublicInstance && storyVisibility === 'public') {
			storyVisibility = defaultStoryVisibility;
		}
	});
	let storyGroupId = $state<string | null>(null);
	let storyDuration = $state<'24h' | '48h' | 'custom' | 'never'>('24h');
	let storyCustomHours = $state(72);
	let storyAutoArchive = $state(true);

	let storyFileInput = $state<HTMLInputElement>();
	let storyCameraInput = $state<HTMLInputElement>();
	let storyCaptionRichInputRef = $state<RichTextInput | null>(null);

	let loading = $state(false);
	let errorMessage = $state('');

	let storyVideoCropStyle = $derived.by(() => {
		const crop = storyMedia?.videoCrop;
		if (!crop || crop.width <= 0 || crop.height <= 0) return '';
		const widthPct = (100 / crop.width).toFixed(4);
		const heightPct = (100 / crop.height).toFixed(4);
		const leftPct = (-(crop.x / crop.width) * 100).toFixed(4);
		const topPct = (-(crop.y / crop.height) * 100).toFixed(4);
		return `position: absolute; width: ${widthPct}%; height: ${heightPct}%; left: ${leftPct}%; top: ${topPct}%; max-width: none; max-height: none; object-fit: fill;`;
	});

	let storyVideoEditBadge = $derived.by(() => {
		if (!storyMedia || storyMedia.type !== 'video') return '';
		const parts: string[] = [];
		if (storyMedia.videoCrop) parts.push('Recadrée 4:5');
		if (storyMedia.videoTrim) {
			const dur = Math.max(0, storyMedia.videoTrim.end - storyMedia.videoTrim.start);
			parts.push(`Coupée (${dur.toFixed(1)}s)`);
		}
		return parts.join(' · ');
	});

	function handleStoryVideoLoadedMetadata(e: Event) {
		const video = e.currentTarget as HTMLVideoElement;
		const trim = storyMedia?.videoTrim;
		if (trim && trim.start > 0 && video.currentTime < trim.start) {
			video.currentTime = trim.start;
		}
	}

	function handleStoryVideoTimeUpdate(e: Event) {
		const video = e.currentTarget as HTMLVideoElement;
		const trim = storyMedia?.videoTrim;
		if (!trim) return;
		if (video.currentTime >= trim.end) {
			video.currentTime = trim.start;
			if (!video.paused) {
				video.play().catch(() => {});
			}
		}
	}

	onDestroy(() => {
		if (storyMedia?.url && storyMedia.url.startsWith('blob:')) {
			try {
				URL.revokeObjectURL(storyMedia.url);
			} catch {
				/* ignore */
			}
		}
		if (pendingVideoDraft?.url && pendingVideoDraft.url !== storyMedia?.url) {
			try {
				URL.revokeObjectURL(pendingVideoDraft.url);
			} catch {
				/* ignore */
			}
		}
	});

	function insertStoryCaptionEmoji(emoji: EmojiItem) {
		storyCaptionRichInputRef?.insertEmoji(emoji);
	}

	function handleStoryFileSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		errorMessage = '';

		if (target.files && target.files.length > 0) {
			const file = target.files[0];
			const maxMb = page.data.instanceSettings?.mediaSettings?.maxMediaSizeMb || 1000;
			const maxBytes = maxMb * 1024 * 1024;
			if (file.size > maxBytes) {
				errorMessage = `Le fichier "${file.name}" dépasse la limite de ${maxMb} Mo.`;
				target.value = '';
				return;
			}

			if (file.type.startsWith('video/')) {
				const url = URL.createObjectURL(file);
				pendingVideoDraft = { file, url, crop: null, trim: null, muted: false };
				videoCropModalOpen = true;
			} else {
				mediaEditor.open([file], '4:5', onStoryEditorSave);
			}
			target.value = '';
		}
	}

	function handleVideoCropApply(result: VideoEditResult) {
		if (!pendingVideoDraft) return;
		const draft = pendingVideoDraft;
		if (storyMedia?.url && storyMedia.url !== draft.url) {
			URL.revokeObjectURL(storyMedia.url);
		}
		storyMedia = {
			file: draft.file,
			url: draft.url,
			type: 'video',
			videoCrop: result.crop,
			videoTrim: result.trim,
			videoMuted: result.muted
		};
		pendingVideoDraft = null;
		videoCropModalOpen = false;
	}

	function handleVideoCropCancel() {
		if (pendingVideoDraft && pendingVideoDraft.url !== storyMedia?.url) {
			URL.revokeObjectURL(pendingVideoDraft.url);
		}
		pendingVideoDraft = null;
		videoCropModalOpen = false;
	}

	function onStoryEditorSave(croppedFile: File) {
		if (storyMedia?.url) URL.revokeObjectURL(storyMedia.url);
		storyMedia = {
			file: croppedFile,
			url: URL.createObjectURL(croppedFile),
			type: croppedFile.type.startsWith('video') ? 'video' : 'image'
		};
	}

	async function submitStory() {
		if (!storyMedia || loading) return;
		loading = true;
		errorMessage = '';

		const formData = new FormData();
		formData.append('file', storyMedia.file);
		formData.append('caption', storyCaption);
		formData.append('visibility', storyVisibility);
		if (storyVisibility === 'group' && storyGroupId) {
			formData.append('groupId', storyGroupId);
		}
		formData.append('duration', storyDuration);
		if (storyDuration === 'custom') {
			formData.append('customHours', String(storyCustomHours));
		}
		formData.append('isArchived', storyAutoArchive ? 'true' : 'false');
		if (storyMedia.type === 'video' && storyMedia.videoCrop) {
			formData.append('videoCrop', JSON.stringify(storyMedia.videoCrop));
		}
		if (storyMedia.type === 'video' && storyMedia.videoTrim) {
			formData.append('videoTrim', JSON.stringify(storyMedia.videoTrim));
		}
		if (storyMedia.type === 'video' && storyMedia.videoMuted) {
			formData.append('videoMuted', 'true');
		}

		// Publication unifiée en arrière-plan avec progression % dans le toast global
		startBackgroundStoryPublish({
			formData,
			username: page.data.sessionUser?.username ?? undefined,
			hasVideo: storyMedia.type === 'video'
		});

		if (onPublished) {
			onPublished();
		} else {
			await goto(resolve('flux'));
		}
	}
</script>

<div class="story-creator">
	{#if errorMessage}
		<div class="alert-box error">
			{errorMessage}
		</div>
	{/if}

	<div class="story-preview-container">
		{#if storyMedia}
			<div class={['media-slide', { 'cropped-video-stage': Boolean(storyVideoCropStyle) }]}>
				{#if storyMedia.type === 'video'}
					<video
						src={storyMedia.url}
						controls={!storyVideoCropStyle}
						autoplay
						muted
						loop
						playsinline
						style={storyVideoCropStyle}
						onloadedmetadata={handleStoryVideoLoadedMetadata}
						ontimeupdate={handleStoryVideoTimeUpdate}
					></video>
				{:else}
					<img src={storyMedia.url} alt="Aperçu Story" />
				{/if}
			</div>

			{#if storyVideoEditBadge}
				<span class="video-edit-badge">{storyVideoEditBadge}</span>
			{/if}

			<div class="story-overlay-actions">
				<button
					type="button"
					class="btn-pill"
					onclick={() => {
						if (!storyMedia) return;
						if (storyMedia.type === 'video') {
							pendingVideoDraft = {
								file: storyMedia.file,
								url: storyMedia.url,
								crop: storyMedia.videoCrop ?? null,
								trim: storyMedia.videoTrim ?? null,
								muted: Boolean(storyMedia.videoMuted)
							};
							videoCropModalOpen = true;
						} else {
							mediaEditor.open([storyMedia.file], '4:5', onStoryEditorSave);
						}
					}}
				>
					<Icon name="action.edit" size={14} /> Modifier
				</button>
				<button
					type="button"
					class="btn-pill danger"
					onclick={() => {
						if (storyMedia?.url) URL.revokeObjectURL(storyMedia.url);
						storyMedia = null;
					}}
				>
					<Icon name="action.close" size={14} /> Retirer
				</button>
			</div>
		{:else}
			<div class="story-placeholder">
				<div class="story-choice-grid">
					<button
						type="button"
						class="story-choice-btn camera"
						onclick={() => storyCameraInput?.click()}
					>
						<span class="choice-icon"><Icon name="media.camera" size={32} /></span>
						<span class="choice-title">Prendre une photo ou vidéo</span>
						<span class="choice-desc">Ouvrir la caméra en direct</span>
					</button>

					<button
						type="button"
						class="story-choice-btn files"
						onclick={() => storyFileInput?.click()}
					>
						<span class="choice-icon"><Icon name="media.image" size={32} /></span>
						<span class="choice-title">Choisir dans la galerie</span>
						<span class="choice-desc">Parcourir vos fichiers</span>
					</button>
				</div>
			</div>
		{/if}
	</div>

	<!-- Input Caméra directe -->
	<input
		type="file"
		accept="image/*,video/*"
		capture="environment"
		bind:this={storyCameraInput}
		onchange={handleStoryFileSelect}
		hidden
	/>

	<!-- Input Fichiers / Galerie classique -->
	<input
		type="file"
		accept="image/jpeg, image/png, image/webp, video/mp4, video/quicktime"
		bind:this={storyFileInput}
		onchange={handleStoryFileSelect}
		hidden
	/>

	{#if storyMedia}
		<!-- Légende optionnelle -->
		<div class="caption-section">
			<RichTextInput
				bind:this={storyCaptionRichInputRef}
				bind:value={storyCaption}
				placeholder="Ajouter une légende (optionnelle)..."
				class="caption-rich-input"
			/>
			<div class="caption-toolbar">
				<EmojiButton onSelect={insertStoryCaptionEmoji} variant="inline" align="left" />
			</div>
		</div>

		<!-- Paramètres de la story -->
		<div class="settings-section">
			<div class="setting-row">
				<span class="label-title">
					<Icon name="status.visibility" size={16} />
					<span>Visibilité</span>
				</span>
				<VisibilitySelect
					initialVisibility={storyVisibility}
					initialGroupId={storyGroupId}
					onToggle={(newVis, newGroupId) => {
						storyVisibility = newVis;
						storyGroupId = newGroupId || null;
					}}
				/>
			</div>

			{#if isOwnPrivateProfile && storyVisibility === 'public'}
				<div class="private-profile-warning">
					<Icon name="status.lock" size={14} />
					<span>
						Votre profil est privé : cette story publique ne sera visible que par vos abonnés tant
						que votre profil reste privé.
					</span>
				</div>
			{/if}

			<div class="setting-row duration-row">
				<span class="label-title">
					<Icon name="status.time" size={16} />
					<span>Durée</span>
				</span>
				<div class="duration-selector">
					<button
						type="button"
						class={['btn-duration', { active: storyDuration === '24h' }]}
						onclick={() => (storyDuration = '24h')}
					>
						{defaultStoryHours}h
					</button>

					<button
						type="button"
						class={['btn-duration', { active: storyDuration === '48h' }]}
						onclick={() => (storyDuration = '48h')}
					>
						48h
					</button>

					<button
						type="button"
						class={['btn-duration', { active: storyDuration === 'custom' }]}
						onclick={() => (storyDuration = 'custom')}
					>
						Autre
					</button>

					<button
						type="button"
						class={['btn-duration', { active: storyDuration === 'never' }]}
						onclick={() => (storyDuration = 'never')}
					>
						Permanente
					</button>
				</div>
			</div>

			{#if storyDuration === 'custom'}
				<div class="custom-hours-box">
					<label for="story_custom_hours_input">Durée en heures :</label>
					<input
						id="story_custom_hours_input"
						type="number"
						min="1"
						max="8760"
						bind:value={storyCustomHours}
						class="custom-hours-input"
					/>
					<span class="custom-hours-hint">
						({Math.max(1, Math.round(storyCustomHours / 24))} jour{Math.round(
							storyCustomHours / 24
						) > 1
							? 's'
							: ''})
					</span>
				</div>
			{/if}

			{#if storyDuration !== 'never'}
				<div class="setting-row archive-row">
					<label class="archive-checkbox-label">
						<input type="checkbox" bind:checked={storyAutoArchive} />
						<div class="archive-text">
							<span class="label-title">Conserver l'archive</span>
							<span class="archive-desc">
								La story n'est pas supprimée définitivement après expiration
							</span>
						</div>
					</label>
				</div>
			{/if}

			<div class="submit-section">
				<button type="button" class="btn-publish" disabled={loading} onclick={submitStory}>
					{loading ? 'Publication...' : 'Publier'}
				</button>
			</div>
		</div>
	{/if}
</div>

{#if videoCropModalOpen && pendingVideoDraft}
	{#await loadVideoCropModal() then { default: VideoCropModal }}
		<VideoCropModal
			open={videoCropModalOpen}
			videoUrl={pendingVideoDraft.url}
			initialCrop={pendingVideoDraft.crop}
			initialTrim={pendingVideoDraft.trim}
			initialMuted={pendingVideoDraft.muted}
			onCancel={handleVideoCropCancel}
			onApply={handleVideoCropApply}
		/>
	{/await}
{/if}

<style>
	.story-creator {
		display: flex;
		flex-direction: column;
		width: 100%;
	}

	.alert-box {
		margin: var(--space-4, 16px);
		padding: var(--space-3, 12px);
		border-radius: var(--space-2, 8px);
		font-size: 0.95rem;
		font-weight: 500;
		text-align: center;
	}
	.alert-box.error {
		background: #fee2e2;
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
	}

	.story-preview-container {
		width: 100%;
		aspect-ratio: 4 / 5;
		background: #000;
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	@media (min-width: 600px) {
		.story-preview-container {
			max-height: 65vh;
			max-width: calc(65vh * 4 / 5);
			margin-inline: auto;
		}
	}

	.media-slide {
		width: 100%;
		height: 100%;
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}

	.media-slide.cropped-video-stage {
		display: block;
	}

	.media-slide img,
	.media-slide video {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}

	.video-edit-badge {
		position: absolute;
		left: 12px;
		bottom: 12px;
		z-index: 10;
		padding: 4px 10px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.72);
		color: #fff;
		font-size: 0.78rem;
		font-weight: 600;
		backdrop-filter: blur(4px);
		border: 1px solid rgba(255, 255, 255, 0.2);
	}

	.private-profile-warning {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 8px;
		background: var(--warning-soft);
		border: 1px solid var(--warning-border);
		color: #92400e;
		font-size: 0.84rem;
		line-height: 1.4;
	}

	.story-overlay-actions {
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
		background: rgba(0, 0, 0, 0.6);
		color: #fff;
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

	.story-placeholder {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: var(--space-6, 24px);
		width: 100%;
		height: 100%;
		box-sizing: border-box;
	}

	.story-choice-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 16px;
		width: 100%;
		max-width: 320px;
	}

	.story-choice-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 24px 16px;
		background: rgba(255, 255, 255, 0.08);
		border: 1px dashed rgba(255, 255, 255, 0.3);
		border-radius: 16px;
		color: #ffffff;
		cursor: pointer;
		transition: all 0.2s ease;
		text-align: center;
	}

	.story-choice-btn:hover {
		background: rgba(255, 255, 255, 0.16);
		border-color: rgba(255, 255, 255, 0.6);
		transform: translateY(-2px);
	}

	.story-choice-btn .choice-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 56px;
		height: 56px;
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.12);
		margin-bottom: 4px;
	}

	.story-choice-btn .choice-title {
		font-weight: 600;
		font-size: 0.95rem;
	}

	.story-choice-btn .choice-desc {
		font-size: 0.8rem;
		color: var(--text-faint);
	}

	.caption-section {
		padding: var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color, #eaeaea);
		position: relative;
	}

	:global(.caption-rich-input) {
		width: 100%;
		min-height: 44px;
		font-size: 1rem;
		font-family: inherit;
		color: var(--text-default, #1a1a1a);
		border: none;
		outline: none;
		box-sizing: border-box;
	}

	.caption-toolbar {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 8px;
		margin-top: 6px;
	}

	.settings-section {
		padding: var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color, #eaeaea);
	}

	.setting-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.label-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--text-secondary);
		line-height: 1;
	}

	.duration-row {
		margin-top: 14px;
	}

	.duration-selector {
		display: inline-flex;
		background: var(--bg-default, #f1f5f9);
		padding: 4px;
		border-radius: 20px;
		gap: 2px;
	}

	.btn-duration {
		padding: 4px 12px;
		background: transparent;
		border: none;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-muted, #64748b);
		border-radius: 16px;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-duration:hover {
		color: var(--text-default, #0f172a);
	}

	.btn-duration.active {
		background: var(--bg-surface, #ffffff);
		color: var(--primary, #0ea5e9);
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
	}

	.custom-hours-box {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 10px;
		padding: 8px 12px;
		background: var(--bg-default, #f8fafc);
		border-radius: 8px;
		font-size: 0.9rem;
	}

	.custom-hours-input {
		width: 70px;
		padding: 4px 8px;
		border: 1px solid var(--border-color, #cbd5e1);
		border-radius: 6px;
		font-size: 0.9rem;
		text-align: center;
	}

	.custom-hours-hint {
		color: var(--text-muted, #64748b);
		font-size: 0.85rem;
	}

	.archive-row {
		margin-top: 14px;
		background: var(--bg-default, #f8fafc);
		padding: 10px 14px;
		border-radius: 8px;
		border: 1px solid var(--border-color, #e2e8f0);
	}

	.archive-checkbox-label {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		cursor: pointer;
		user-select: none;
	}

	.archive-checkbox-label input[type='checkbox'] {
		margin-top: 3px;
		cursor: pointer;
		width: 16px;
		height: 16px;
		accent-color: var(--primary, #0ea5e9);
	}

	.archive-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.archive-desc {
		font-size: 0.8rem;
		color: var(--text-muted, #64748b);
		line-height: 1.35;
	}

	.submit-section {
		padding: var(--space-6, 24px) 0 var(--space-4, 16px) 0;
	}

	.btn-publish {
		width: 100%;
		padding: var(--space-4, 16px);
		background: var(--primary, #0ea5e9);
		color: #fff;
		border: none;
		border-radius: 30px;
		font-weight: bold;
		font-size: 1.1rem;
		cursor: pointer;
	}

	.btn-publish:disabled {
		opacity: 0.5;
	}
</style>
