<script lang="ts">
	/**
	 * @component ModifierPostPage
	 * @domain post
	 * @description Page d'édition d'une publication existante (modification des slides du carrousel, de la légende, des tags et des assets joints).
	 *
	 * @responsibilities
	 * - Charger le contenu initial du post (texte, médias, tags, visibilité, pack joint).
	 * - Gérer l'ajout/suppression/recadrage de médias et panneaux texte avec upload asynchrone.
	 * - Enregistrer les modifications et rafraîchir l'état du flux.
	 */

	import { enhance } from '$app/forms';
	import { onDestroy, untrack } from 'svelte';
	import { invalidateAll, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		computeActiveTags,
		createPostEditorController,
		extractHashtagsFromPost
	} from '#lib/client/stores/postEditor.svelte.ts';
	import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';
	import {
		shouldUseBackgroundPublish,
		startBackgroundPostUpdate
	} from '#lib/client/stores/backgroundPublish.svelte.ts';
	import { generateId } from '#lib/utils/id.ts';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import MentionSuggestions from '#lib/components/ui/MentionSuggestions.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import AttachedAssetPicker from '#lib/components/post/editor/AttachedAssetPicker.svelte';
	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import RichTextInput from '#lib/components/ui/RichTextInput.svelte';
	import CarouselSlideEditor from '#lib/components/post/editor/CarouselSlideEditor.svelte';
	import CarouselThumbnailsBar from '#lib/components/post/editor/CarouselThumbnailsBar.svelte';
	import PostTagsEditor from '#lib/components/post/editor/PostTagsEditor.svelte';
	import { t } from '#lib/i18n/index.ts';
	let videoCropModalPromise: Promise<
		typeof import('#lib/components/post/editor/VideoCropModal.svelte')
	> | null = null;
	function loadVideoCropModal() {
		return (videoCropModalPromise ??= import('#lib/components/post/editor/VideoCropModal.svelte'));
	}
	import type { AssetPackSummary, EmojiPackPayload, IconPackPayload } from '#lib/assets/types.ts';
	import type {
		CarouselItem as DbCarouselItem,
		EditorCarouselItem,
		EmojiItem,
		EmojiSet,
		IconSet,
		PostVisibility,
		TrendingTagItem,
		InstanceSettingsData
	} from '#lib/types/index.ts';

	interface Props {
		data: {
			post: {
				id: string;
				content?: string;
				mediaUrls?: DbCarouselItem[];
				visibility: PostVisibility;
				tags?: string[];
				attachedPack?: AssetPackSummary | null;
			};
			trendingTags?: TrendingTagItem[];
			userOwnedAssetPacks?: AssetPackSummary[];
			instanceSettings?: InstanceSettingsData;
		};
		form?: { success?: boolean; message?: string };
	}

	let { data, form }: Props = $props();

	function packToIconSet(pack: AssetPackSummary): IconSet {
		const payload = pack.payload as IconPackPayload | undefined;
		return {
			id: pack.id,
			ownerId: pack.ownerId,
			owner: pack.owner ?? undefined,
			name: pack.name,
			description: pack.description,
			icons: payload?.icons || {},
			fallback: payload?.fallback || 'lucide',
			isPublished: pack.isPublished,
			isDeletedByOwner: pack.isDeletedByOwner,
			isInstanceDefault: pack.isInstanceDefault,
			createdAt: new Date(pack.createdAt),
			updatedAt: new Date(pack.updatedAt)
		};
	}

	function packToEmojiSet(pack: AssetPackSummary): EmojiSet {
		const payload = pack.payload as EmojiPackPayload | undefined;
		return {
			id: pack.id,
			ownerId: pack.ownerId,
			owner: pack.owner ?? undefined,
			name: pack.name,
			description: pack.description,
			emojis: Array.isArray(payload?.emojis) ? payload.emojis : [],
			favoriteEmojiIds: [],
			isPublished: pack.isPublished,
			isDeletedByOwner: pack.isDeletedByOwner,
			isInstanceDefault: pack.isInstanceDefault,
			createdAt: new Date(pack.createdAt),
			updatedAt: new Date(pack.updatedAt)
		};
	}

	const mergedOwnedIconSets = $derived.by<IconSet[]>(() =>
		(data.userOwnedAssetPacks || []).filter((p) => p.kind === 'icon').map(packToIconSet)
	);

	const mergedOwnedEmojiSets = $derived.by<EmojiSet[]>(() =>
		(data.userOwnedAssetPacks || []).filter((p) => p.kind === 'emoji').map(packToEmojiSet)
	);

	let attachedIconSet = $state<IconSet | null>(
		untrack(() =>
			data.post.attachedPack?.kind === 'icon' ? packToIconSet(data.post.attachedPack) : null
		)
	);
	let attachedEmojiSet = $state<EmojiSet | null>(
		untrack(() =>
			data.post.attachedPack?.kind === 'emoji' ? packToEmojiSet(data.post.attachedPack) : null
		)
	);

	let captionRichInputRef = $state<RichTextInput | null>(null);
	let captionMentionRef: MentionSuggestions | undefined = $state();

	function insertCaptionEmoji(emoji: EmojiItem) {
		captionRichInputRef?.insertEmoji(emoji);
	}

	let isSaving = $state(false);

	function initialItems(): EditorCarouselItem[] {
		const media = data.post.mediaUrls as DbCarouselItem[];
		if (!media || media.length === 0) {
			return [
				{ id: generateId(), type: 'text', text: '', url: '', isUploading: false, align: 'left' }
			];
		}
		return media.map((item) => ({
			id: generateId(),
			type: item.type,
			text: item.type === 'text' ? item.content : '',
			url: item.type !== 'text' ? item.content : '',
			isUploading: false,
			align: item.align || (media.length === 1 && item.type === 'text' ? 'left' : 'center')
		}));
	}

	let items = $state<EditorCarouselItem[]>(initialItems());
	let currentIndex = $state(0);
	let caption = $state(untrack(() => data.post.content || ''));
	let visibility = $state<PostVisibility>(untrack(() => data.post.visibility));
	let errorMessage = $state('');
	let isSimpleText = $derived(items.length === 1 && items[0].type === 'text');

	const postEditor = createPostEditorController({
		getItems: () => items,
		setItems: (next) => {
			items = next;
		},
		getCurrentIndex: () => currentIndex,
		setCurrentIndex: (next) => {
			currentIndex = next;
		},
		getMaxMediaSizeMb: () => data.instanceSettings?.mediaSettings?.maxMediaSizeMb || 1000,
		setErrorMessage: (msg) => {
			errorMessage = msg;
		}
	});

	onDestroy(() => {
		for (const item of items) {
			if (item.url && item.url.startsWith('blob:')) {
				try {
					URL.revokeObjectURL(item.url);
				} catch {
					/* ignore */
				}
			}
		}
	});

	let fileInput = $state<HTMLInputElement>();

	function removeItem(index: number) {
		const item = items[index];
		if (item.url && item.url.startsWith('blob:')) URL.revokeObjectURL(item.url);

		items.splice(index, 1);

		if (items.length === 0) {
			items = [
				{
					id: generateId(),
					type: 'text',
					text: '',
					url: '',
					isUploading: false,
					align: isSimpleText ? 'left' : 'center'
				}
			];
			currentIndex = 0;
		} else if (currentIndex >= items.length) {
			currentIndex = items.length - 1;
		}
	}

	let customTags = $state<string[]>(untrack(() => data.post.tags || []));
	let removedTags = $state<string[]>([]);

	let detectedTagsFromText = $derived(extractHashtagsFromPost(items, caption, isSimpleText));
	let allActiveTags = $derived(computeActiveTags(customTags, detectedTagsFromText, removedTags));
</script>

<div class="edit-post-page">
	<PageHeader title={t('publish.edit.title')} back_location={`/post/${data.post.id}`}>
		<button
			type="submit"
			form="edit-post-form"
			class="header-save-btn"
			disabled={isSaving ||
				(isSimpleText && !items[0].text.trim() && !attachedIconSet && !attachedEmojiSet)}
		>
			{#if isSaving}
				<Icon name="status.time" size={18} />
			{:else}
				{t('publish.edit.save')}
			{/if}
		</button>
	</PageHeader>

	<main class="form-container">
		{#if form?.success}
			<div class="success-banner">{t('publish.edit.updatedSuccess')}</div>
		{/if}
		{#if errorMessage || form?.message}
			<div class="error-banner">{errorMessage || form?.message}</div>
		{/if}

		<form
			id="edit-post-form"
			method="POST"
			enctype="multipart/form-data"
			{@attach enhance(({ formData, cancel }) => {
				isSaving = true;

				let layout = items.map((item) => {
					if (item.type === 'text') {
						return {
							type: 'text',
							content: item.text,
							align: item.align || (isSimpleText ? 'left' : 'center')
						};
					}
					if (item.file) {
						return {
							type: 'media',
							videoCrop: item.videoCrop ?? null,
							videoTrim: item.videoTrim ?? null,
							videoMuted: Boolean(item.videoMuted)
						};
					}
					return { type: item.type, content: item.url };
				});

				if (
					items.length === 1 &&
					items[0].type === 'text' &&
					!items[0].text.trim() &&
					(attachedIconSet || attachedEmojiSet)
				) {
					layout = [];
				}

				const useBackground = shouldUseBackgroundPublish(items);
				const targetFormData = useBackground ? new FormData() : formData;

				targetFormData.set('layout', JSON.stringify(layout));
				targetFormData.set('caption', caption);
				targetFormData.set('attachedPackId', attachedIconSet?.id || attachedEmojiSet?.id || '');
				targetFormData.set('visibility', visibility);
				targetFormData.set('tags', JSON.stringify(allActiveTags));
				targetFormData.delete('media');

				let hasLocalVideo = false;
				for (const item of items) {
					if (item.type !== 'text' && item.file) {
						targetFormData.append('media', item.file);
						if (item.type === 'video' || item.file.type.startsWith('video/')) {
							hasLocalVideo = true;
						}
					}
				}

				if (useBackground) {
					cancel();
					startBackgroundPostUpdate({
						postId: data.post.id,
						formData: targetFormData,
						username: page.data.sessionUser?.username,
						hasVideo: hasLocalVideo
					});
					const hasNavigated = sessionStorage.getItem('app_navigated') === 'true';
					if (hasNavigated) {
						window.history.back();
					} else {
						goto(resolve(`post/${data.post.id}`), { replace: true });
					}
					return;
				}

				return async ({ result, update }) => {
					if (result.type === 'success') {
						clearMainFeedState();
						await invalidateAll();
						const hasNavigated = sessionStorage.getItem('app_navigated') === 'true';
						if (hasNavigated) {
							window.history.back();
						} else {
							goto(resolve(`post/${data.post.id}`), { replace: true });
						}
					} else {
						await update({ reset: false });
						isSaving = false;
					}
				};
			})}
		>
			<CarouselSlideEditor
				item={items[currentIndex]}
				{isSimpleText}
				onRemove={() => removeItem(currentIndex)}
				onEditMedia={() => postEditor.editMediaItem(currentIndex)}
			/>

			<input
				type="file"
				multiple
				accept="image/jpeg, image/png, image/webp, video/mp4, video/quicktime"
				bind:this={fileInput}
				onchange={postEditor.handleFileSelect}
				hidden
			/>

			{#if isSimpleText}
				<div class="simple-actions">
					<button type="button" class="btn-add-media" onclick={() => fileInput?.click()}>
						<span class="btn-icon"><Icon name="media.camera" size={16} /></span>
						<span class="btn-text">{t('publish.page.addMedia')}</span>
					</button>
					<button type="button" class="btn-add-text" onclick={postEditor.addTextPanel}>
						<span class="btn-icon"><Icon name="media.text" size={16} /></span>
						<span class="btn-text">{t('publish.page.addTextPanel')}</span>
					</button>
				</div>
			{/if}

			{#if !isSimpleText}
				<CarouselThumbnailsBar
					bind:currentIndex
					{items}
					onMove={postEditor.move}
					onAddMedia={() => fileInput?.click()}
					onAddText={postEditor.addTextPanel}
				/>

				<div class="caption-section">
					<MentionSuggestions
						bind:this={captionMentionRef}
						bind:value={caption}
						inputElement={captionRichInputRef?.getElement()}
					/>
					<RichTextInput
						bind:this={captionRichInputRef}
						bind:value={caption}
						placeholder={t('publish.page.captionPlaceholder')}
						class="caption-rich-input"
						onkeydown={(e) => {
							captionMentionRef?.handleKeydown(e);
						}}
					/>

					<div class="caption-toolbar">
						<EmojiButton onSelect={insertCaptionEmoji} variant="inline" align="left" />
					</div>
				</div>
			{/if}

			<AttachedAssetPicker
				bind:attachedIconSet
				bind:attachedEmojiSet
				userOwnedIconSets={mergedOwnedIconSets}
				userOwnedEmojiSets={mergedOwnedEmojiSets}
			/>

			<PostTagsEditor
				bind:customTags
				bind:removedTags
				activeTags={allActiveTags}
				trendingTags={data.trendingTags}
			/>
		</form>
	</main>
</div>

{#if postEditor.videoCropIndex !== null && postEditor.videoCropItem?.type === 'video'}
	{#await loadVideoCropModal() then { default: VideoCropModal }}
		<VideoCropModal
			open={true}
			videoUrl={postEditor.videoCropItem?.url || ''}
			initialCrop={postEditor.videoCropItem?.videoCrop ?? null}
			initialTrim={postEditor.videoCropItem?.videoTrim ?? null}
			initialMuted={Boolean(postEditor.videoCropItem?.videoMuted)}
			onCancel={postEditor.closeVideoCrop}
			onApply={postEditor.handleApplyVideoEdit}
		/>
	{/await}
{/if}

<style>
	.edit-post-page {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: var(--bg-surface);
	}

	.header-save-btn {
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		padding: 6px 14px;
		border-radius: 20px;
		font-weight: 600;
		font-size: 0.9rem;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 90px;
		height: 32px;
		transition: background 0.15s;
	}

	.header-save-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.form-container {
		flex: 1;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
	}

	.success-banner {
		background: var(--success-soft);
		color: var(--success-text);
		padding: 12px 16px;
		font-size: 0.9rem;
		text-align: center;
		font-weight: 500;
	}

	.error-banner {
		background: var(--danger-soft);
		color: var(--danger-text);
		padding: 12px 16px;
		font-size: 0.9rem;
		text-align: center;
		font-weight: 500;
	}

	.simple-actions {
		padding: var(--space-4, 16px);
		display: flex;
		gap: 10px;
	}

	.simple-actions button {
		flex: 1;
		padding: var(--space-3, 12px);
		background: var(--bg-default);
		border: none;
		border-radius: var(--space-2, 8px);
		font-family: inherit;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text-default);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		line-height: 1;
	}

	.btn-add-media,
	.btn-add-text {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		line-height: 1;
	}

	.simple-actions .btn-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		line-height: 1;
		flex-shrink: 0;
	}

	.simple-actions .btn-text {
		display: inline-flex;
		align-items: center;
		line-height: 1;
	}

	.caption-section {
		padding: var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color);
		position: relative;
	}

	:global(.caption-rich-input) {
		width: 100%;
		min-height: 44px;
		font-size: 1rem;
		font-family: inherit;
		color: var(--text-default);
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
</style>
