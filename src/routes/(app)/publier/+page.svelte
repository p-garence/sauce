<script lang="ts">
	/**
	 * @component PublierPage
	 * @domain post
	 * @description Page principale de création de publications (texte simple, carrousel multimédia) ou de stories.
	 *
	 * @responsibilities
	 * - Permettre le basculement rapide entre mode publication classique et mode story éphémère.
	 * - Orchestrer la composition du carrousel avec les sous-composants dédiés.
	 * - Gérer les tags, la visibilité et les packs d'assets joints.
	 * - Soumettre le formulaire multipart vers le serveur et actualiser l'état du flux.
	 */

	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import type {
		EditorCarouselItem,
		EmojiItem,
		EmojiSet,
		IconSet,
		PostDraftDetail,
		PostDraftSummary,
		PostVisibility,
		TrendingTagItem
	} from '$lib/types';
	import { mediaEditor } from '$lib/client/mediaEditorState.svelte';
	import { publishComposer } from '$lib/client/publishComposerState.svelte';
	import {
		shouldUseBackgroundPublish,
		startBackgroundPublish
	} from '$lib/client/backgroundPublish.svelte';
	import { clearProfileState } from '$lib/client/profileMemory.svelte.js';
	import { clearMainFeedState } from '$lib/client/feedMemory.svelte';
	import { generateId } from '$lib/utils/id';
	import TopNav from '$lib/components/navigation/TopNav.svelte';
	import VisibilitySelect from '$lib/components/post/VisibilitySelect.svelte';
	import MentionSuggestions from '$lib/components/ui/MentionSuggestions.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import AttachedAssetPicker from '$lib/components/post/editor/AttachedAssetPicker.svelte';
	import EmojiButton from '$lib/components/ui/EmojiButton.svelte';
	import RichTextInput from '$lib/components/ui/RichTextInput.svelte';
	import TrendingTagsBar from '$lib/components/post/TrendingTagsBar.svelte';
	import CarouselSlideEditor from '$lib/components/post/editor/CarouselSlideEditor.svelte';
	import CarouselThumbnailsBar from '$lib/components/post/editor/CarouselThumbnailsBar.svelte';
	import DraftToolbar from '$lib/components/post/editor/DraftToolbar.svelte';
	import DraftsModal from '$lib/components/post/editor/DraftsModal.svelte';
	import VideoCropModal, {
		type VideoEditResult
	} from '$lib/components/post/editor/VideoCropModal.svelte';
	import StoryCreator from '$lib/components/stories/StoryCreator.svelte';

	interface Props {
		form?: { message?: string };
		data: {
			trendingTags?: TrendingTagItem[];
			initialIconSet?: IconSet | null;
			initialEmojiSet?: EmojiSet | null;
			userOwnedIconSets?: IconSet[];
			userOwnedEmojiSets?: EmojiSet[];
			initialDrafts?: PostDraftSummary[];
			sessionUser: { id: string; username?: string };
		};
	}

	let { form, data }: Props = $props();

	let errorMessage = $state('');
	let successMessage = $state('');
	let loading = $state(false);
	let isSavingDraft = $state(false);
	let isDraftModalOpen = $state(false);
	let isLoadingDrafts = $state(false);
	let isDraftActionBusy = $state(false);
	let pendingRemoveIndex = $state<number | null>(null);
	let videoCropIndex = $state<number | null>(null);
	let videoCropItem = $derived(
		videoCropIndex !== null ? (publishComposer.items[videoCropIndex] ?? null) : null
	);

	let drafts = $state<PostDraftSummary[]>(untrack(() => data.initialDrafts || []));

	let publishMode = $state<'post' | 'story'>(
		page.url.searchParams.get('type') === 'story' ? 'story' : 'post'
	);

	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);
	let defaultVisibility = $derived<PostVisibility>(
		!isPublicInstance
			? (page.data.instanceSettings?.privacySettings?.defaultPostVisibility === 'public'
					? 'followers'
					: page.data.instanceSettings?.privacySettings?.defaultPostVisibility) || 'followers'
			: page.data.instanceSettings?.privacySettings?.defaultPostVisibility || 'public'
	);

	// Synchronisation du pack d'icônes/émojis sélectionné avec le store
	let attachedIconSet = $state<IconSet | null>(untrack(() => data.initialIconSet || null));
	let attachedEmojiSet = $state<EmojiSet | null>(untrack(() => data.initialEmojiSet || null));

	function syncPacksFromStore() {
		const iconId = publishComposer.attachedIconSetId;
		attachedIconSet = iconId
			? (data.userOwnedIconSets || []).find((s) => s.id === iconId) ||
				(data.initialIconSet?.id === iconId ? data.initialIconSet : null)
			: null;

		const emojiId = publishComposer.attachedEmojiSetId;
		attachedEmojiSet = emojiId
			? (data.userOwnedEmojiSets || []).find((s) => s.id === emojiId) ||
				(data.initialEmojiSet?.id === emojiId ? data.initialEmojiSet : null)
			: null;
	}

	onMount(async () => {
		await publishComposer.initForUser(data.sessionUser.id, defaultVisibility);

		if (data.initialIconSet) {
			publishComposer.attachedIconSetId = data.initialIconSet.id;
			publishComposer.attachedEmojiSetId = null;
			publishComposer.schedulePersist(true);
		} else if (data.initialEmojiSet) {
			publishComposer.attachedEmojiSetId = data.initialEmojiSet.id;
			publishComposer.attachedIconSetId = null;
			publishComposer.schedulePersist(true);
		}

		syncPacksFromStore();
	});

	$effect(() => {
		if (!isPublicInstance && publishComposer.visibility === 'public') {
			publishComposer.visibility = defaultVisibility;
		}
	});

	// Synchroniser les packs sélectionnés par l'utilisateur dans AttachedAssetPicker vers le store
	$effect(() => {
		const nextIconId = attachedIconSet?.id || null;
		const nextEmojiId = attachedEmojiSet?.id || null;
		if (
			publishComposer.initializedForUserId &&
			!publishComposer.isHydrating &&
			(publishComposer.attachedIconSetId !== nextIconId ||
				publishComposer.attachedEmojiSetId !== nextEmojiId)
		) {
			publishComposer.attachedIconSetId = nextIconId;
			publishComposer.attachedEmojiSetId = nextEmojiId;
		}
	});

	// Persistance automatique dans IndexedDB pour survivre au F5
	$effect(() => {
		const _fingerprint = [
			publishComposer.activeDraftId,
			publishComposer.caption,
			publishComposer.visibility,
			publishComposer.groupId,
			publishComposer.currentIndex,
			publishComposer.attachedIconSetId,
			publishComposer.attachedEmojiSetId,
			publishComposer.customTags.join(','),
			publishComposer.removedTags.join(','),
			...publishComposer.items.map(
				(i) =>
					`${i.id}:${i.type}:${i.text}:${i.align || ''}:${i.url}:${i.videoCrop ? `${i.videoCrop.x},${i.videoCrop.y},${i.videoCrop.width},${i.videoCrop.height}` : ''}:${i.videoTrim ? `${i.videoTrim.start},${i.videoTrim.end}` : ''}`
			)
		].join('|');
		void _fingerprint;

		if (publishComposer.initializedForUserId && !publishComposer.isHydrating) {
			publishComposer.schedulePersist(false);
		}
	});

	let fileInput = $state<HTMLInputElement>();
	let captionRichInputRef = $state<RichTextInput | null>(null);
	let captionMentionRef: MentionSuggestions | undefined = $state();

	function insertCaptionEmoji(emoji: EmojiItem) {
		captionRichInputRef?.insertEmoji(emoji);
	}

	let isSimpleText = $derived(
		publishComposer.items.length === 1 && publishComposer.items[0].type === 'text'
	);

	function showTempSuccess(msg: string) {
		successMessage = msg;
		setTimeout(() => {
			if (successMessage === msg) successMessage = '';
		}, 3500);
	}

	function handleFileSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		errorMessage = '';

		if (target.files && target.files.length > 0) {
			const maxMb = page.data.instanceSettings?.mediaSettings?.maxMediaSizeMb || 1000;
			const maxBytes = maxMb * 1024 * 1024;
			const validFiles = Array.from(target.files).filter((file) => {
				if (file.size > maxBytes) {
					errorMessage = `Le fichier "${file.name}" dépasse la taille maximale de ${maxMb} Mo.`;
					return false;
				}
				return true;
			});

			const imageFiles = validFiles.filter((file) => !file.type.startsWith('video'));
			const videoFiles = validFiles.filter((file) => file.type.startsWith('video'));

			for (const videoFile of videoFiles) {
				onEditorSave(videoFile);
			}

			if (imageFiles.length > 0) {
				mediaEditor.open(imageFiles, '4:5', onEditorSave);
			} else if (videoFiles.length === 1) {
				videoCropIndex = publishComposer.currentIndex;
			}
			target.value = '';
		}
	}

	function onEditorSave(croppedFile: File) {
		const newItem: EditorCarouselItem = {
			id: generateId(),
			type: croppedFile.type.startsWith('video') ? 'video' : 'image',
			text: '',
			url: URL.createObjectURL(croppedFile),
			file: croppedFile,
			videoCrop: null,
			videoTrim: null
		};

		if (
			publishComposer.items.length === 1 &&
			publishComposer.items[0].type === 'text' &&
			publishComposer.items[0].text.trim() === ''
		) {
			publishComposer.items = [newItem];
			publishComposer.currentIndex = 0;
		} else {
			publishComposer.items = [...publishComposer.items, newItem];
			publishComposer.currentIndex = publishComposer.items.length - 1;
		}
		publishComposer.schedulePersist(true);
	}

	async function editMediaItem(index: number) {
		const item = publishComposer.items[index];
		if (!item) return;

		if (item.type === 'video') {
			if (item.file) {
				videoCropIndex = index;
			}
			return;
		}

		let fileToEdit = item.file;
		if (!fileToEdit && item.url) {
			try {
				const res = await fetch(item.url);
				const blob = await res.blob();
				const filename = item.url.split('/').pop() || 'photo.webp';
				fileToEdit = new File([blob], filename, { type: blob.type || 'image/webp' });
			} catch (e) {
				console.error("Impossible de charger l'image pour modification:", e);
				return;
			}
		}

		if (fileToEdit) {
			mediaEditor.open([fileToEdit], '4:5', (croppedFile: File) => {
				if (item.url && item.url.startsWith('blob:')) {
					URL.revokeObjectURL(item.url);
				}
				publishComposer.items[index] = {
					...item,
					file: croppedFile,
					url: URL.createObjectURL(croppedFile),
					poster: undefined,
					type: croppedFile.type.startsWith('video') ? 'video' : 'image'
				};
				publishComposer.schedulePersist(true);
			});
		}
	}

	function handleApplyVideoEdit(result: VideoEditResult) {
		if (videoCropIndex === null) return;
		const item = publishComposer.items[videoCropIndex];
		if (item && item.type === 'video') {
			publishComposer.items[videoCropIndex] = {
				...item,
				videoCrop: result.crop,
				videoTrim: result.trim
			};
			publishComposer.schedulePersist(true);
		}
		videoCropIndex = null;
	}

	function addTextPanel() {
		publishComposer.items = [
			...publishComposer.items,
			{ id: generateId(), type: 'text', text: '', url: '', file: null, align: 'center' }
		];
		publishComposer.currentIndex = publishComposer.items.length - 1;
		publishComposer.schedulePersist(true);
	}

	function requestRemoveItem(index: number) {
		const item = publishComposer.items[index];
		if (!item) return;

		if (item.type === 'text' && !item.text.trim()) {
			publishComposer.removeItemAt(index);
			return;
		}

		pendingRemoveIndex = index;
	}

	function confirmRemoveItem() {
		if (pendingRemoveIndex === null) return;
		publishComposer.removeItemAt(pendingRemoveIndex);
		pendingRemoveIndex = null;
	}

	function move(index: number, direction: 'left' | 'right') {
		const newIndex = direction === 'left' ? index - 1 : index + 1;
		if (newIndex >= 0 && newIndex < publishComposer.items.length) {
			const next = [...publishComposer.items];
			const temp = next[index];
			next[index] = next[newIndex];
			next[newIndex] = temp;
			publishComposer.items = next;
			publishComposer.currentIndex = newIndex;
			publishComposer.schedulePersist(true);
		}
	}

	let tagInputValue = $state('');

	function addCustomTag(rawInput: string) {
		if (!rawInput.trim()) return;
		const tokens = rawInput
			.split(/[\s,]+/)
			.map((t) => t.trim().toLowerCase().replace(/^#+/, '').slice(0, 50))
			.filter((t) => t.length > 0);

		for (const token of tokens) {
			publishComposer.removedTags = publishComposer.removedTags.filter((t) => t !== token);
			if (!publishComposer.customTags.includes(token)) {
				publishComposer.customTags = [...publishComposer.customTags, token];
			}
		}
		tagInputValue = '';
	}

	function removeTag(tagName: string) {
		publishComposer.customTags = publishComposer.customTags.filter((t) => t !== tagName);
		if (!publishComposer.removedTags.includes(tagName)) {
			publishComposer.removedTags = [...publishComposer.removedTags, tagName];
		}
	}

	function handleTagKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
			e.preventDefault();
			addCustomTag(tagInputValue);
		}
	}

	let detectedTagsFromText = $derived.by(() => {
		const text = isSimpleText
			? publishComposer.items[0].text || ''
			: `${publishComposer.caption || ''} ${publishComposer.items
					.filter((i) => i.type === 'text')
					.map((i) => i.text || '')
					.join(' ')}`;
		const matches = text.match(/#([a-zA-Z0-9_\p{L}]+)/gu);
		if (!matches) return [];
		return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase())));
	});

	let allActiveTags = $derived(
		Array.from(new Set([...publishComposer.customTags, ...detectedTagsFromText])).filter(
			(t) => !publishComposer.removedTags.includes(t)
		)
	);

	async function refreshDraftsList() {
		isLoadingDrafts = true;
		try {
			const res = await fetch(resolve('/api/drafts'));
			if (res.ok) {
				const json = (await res.json()) as { drafts?: PostDraftSummary[] };
				drafts = json.drafts || [];
			}
		} catch {
			// Conserver la liste existante
		} finally {
			isLoadingDrafts = false;
		}
	}

	async function openDraftsModal() {
		isDraftModalOpen = true;
		await refreshDraftsList();
	}

	async function saveCurrentDraft(resetAfter = true): Promise<boolean> {
		if (!publishComposer.hasContent || isSavingDraft) return false;
		isSavingDraft = true;
		errorMessage = '';

		try {
			const { layout, files } = publishComposer.buildFormPayload();
			const formData = new FormData();
			if (publishComposer.activeDraftId) {
				formData.set('draftId', publishComposer.activeDraftId);
			}
			formData.set('caption', publishComposer.caption);
			formData.set('visibility', publishComposer.visibility);
			if (publishComposer.visibility === 'group' && publishComposer.groupId) {
				formData.set('groupId', publishComposer.groupId);
			}
			formData.set('iconSetId', attachedIconSet?.id || '');
			formData.set('emojiSetId', attachedEmojiSet?.id || '');
			formData.set('customTags', JSON.stringify(publishComposer.customTags));
			formData.set('removedTags', JSON.stringify(publishComposer.removedTags));
			formData.set('layout', JSON.stringify(layout));

			for (const file of files) {
				formData.append('media', file);
			}

			const res = await fetch(resolve('/api/drafts'), {
				method: 'POST',
				body: formData
			});
			const result = (await res.json()) as {
				success?: boolean;
				message?: string;
				drafts?: PostDraftSummary[];
			};

			if (!res.ok || !result.success) {
				errorMessage = result.message || 'Impossible de sauvegarder le brouillon.';
				return false;
			}

			if (result.drafts) {
				drafts = result.drafts;
			}

			if (resetAfter) {
				publishComposer.reset(defaultVisibility);
				attachedIconSet = null;
				attachedEmojiSet = null;
				showTempSuccess('Brouillon sauvegardé.');
			}

			return true;
		} catch {
			errorMessage = 'Erreur réseau lors de la sauvegarde du brouillon.';
			return false;
		} finally {
			isSavingDraft = false;
		}
	}

	async function handleSelectDraft(draftId: string, saveCurrentFirst: boolean) {
		isDraftActionBusy = true;
		errorMessage = '';
		try {
			if (saveCurrentFirst) {
				const saved = await saveCurrentDraft(false);
				if (!saved) return;
			}

			const res = await fetch(resolve(`/api/drafts/${draftId}`));
			if (!res.ok) {
				errorMessage = 'Ce brouillon est introuvable ou a déjà été supprimé.';
				await refreshDraftsList();
				return;
			}

			const json = (await res.json()) as { draft?: PostDraftDetail };
			if (json.draft) {
				publishComposer.loadFromServerDraft(json.draft);
				syncPacksFromStore();
				isDraftModalOpen = false;
			}
		} catch {
			errorMessage = 'Impossible de charger ce brouillon.';
		} finally {
			isDraftActionBusy = false;
		}
	}

	async function handleDeleteDraft(draftId: string) {
		isDraftActionBusy = true;
		errorMessage = '';
		try {
			const res = await fetch(resolve(`/api/drafts/${draftId}`), { method: 'DELETE' });
			if (res.ok) {
				const json = (await res.json()) as { drafts?: PostDraftSummary[] };
				drafts = json.drafts || drafts.filter((d) => d.id !== draftId);
				if (publishComposer.activeDraftId === draftId) {
					publishComposer.activeDraftId = null;
					publishComposer.schedulePersist(true);
				}
			} else {
				errorMessage = 'Impossible de supprimer ce brouillon.';
			}
		} catch {
			errorMessage = 'Erreur réseau lors de la suppression du brouillon.';
		} finally {
			isDraftActionBusy = false;
		}
	}
</script>

<div class="publish-wrapper">
	<TopNav title="Nouveau" />

	<div class="mode-tabs">
		<button
			type="button"
			class="mode-tab"
			class:active={publishMode === 'post'}
			onclick={() => (publishMode = 'post')}
		>
			Post
		</button>
		<button
			type="button"
			class="mode-tab"
			class:active={publishMode === 'story'}
			onclick={() => (publishMode = 'story')}
		>
			Story
		</button>
	</div>

	{#if errorMessage || form?.message}
		<div class="alert-box error">
			{errorMessage || form?.message}
		</div>
	{/if}

	{#if successMessage}
		<div class="alert-box success">
			{successMessage}
		</div>
	{/if}

	{#if publishMode === 'story'}
		<StoryCreator />
	{:else}
		<form
			method="POST"
			enctype="multipart/form-data"
			use:enhance={({ formData, cancel }) => {
				errorMessage = '';

				let { layout, files } = publishComposer.buildFormPayload();

				if (
					publishComposer.items.length === 1 &&
					publishComposer.items[0].type === 'text' &&
					!publishComposer.items[0].text.trim() &&
					(attachedIconSet || attachedEmojiSet)
				) {
					layout = [];
				}

				formData.set('layout', JSON.stringify(layout));
				formData.delete('media');
				for (const file of files) {
					formData.append('media', file);
				}

				formData.set('caption', publishComposer.caption);
				formData.set('iconSetId', attachedIconSet?.id || '');
				formData.set('emojiSetId', attachedEmojiSet?.id || '');
				formData.set('draftId', publishComposer.activeDraftId || '');

				formData.set('visibility', publishComposer.visibility);
				if (publishComposer.visibility === 'group' && publishComposer.groupId) {
					formData.set('groupId', publishComposer.groupId);
				}
				formData.set('tags', JSON.stringify(allActiveTags));

				// Mode arrière-plan pour les vidéos ou gros fichiers (> 5 Mo)
				if (shouldUseBackgroundPublish(publishComposer.items)) {
					cancel();
					const hasVideo = publishComposer.items.some(
						(i) => i.type === 'video' || Boolean(i.file?.type.startsWith('video/'))
					);
					startBackgroundPublish({
						formData,
						username: data.sessionUser.username,
						hasVideo
					});
					publishComposer.reset(defaultVisibility);
					attachedIconSet = null;
					attachedEmojiSet = null;
					void goto(resolve('/flux'));
					return;
				}

				loading = true;

				clearMainFeedState();
				if (data.sessionUser.username) {
					clearProfileState(data.sessionUser.username, 'posts');
				}

				return async ({ result, update }) => {
					clearMainFeedState();
					if (data.sessionUser.username) {
						clearProfileState(data.sessionUser.username, 'posts');
					}
					if (result.type === 'redirect' || result.type === 'success') {
						publishComposer.reset(defaultVisibility);
						attachedIconSet = null;
						attachedEmojiSet = null;
					}
					await update();
					loading = false;
				};
			}}
		>
			<DraftToolbar
				draftsCount={drafts.length}
				activeDraftId={publishComposer.activeDraftId}
				canSave={publishComposer.hasContent}
				isSaving={isSavingDraft}
				onOpenDrafts={openDraftsModal}
				onSaveDraft={() => saveCurrentDraft(true)}
			/>

			{#key publishComposer.items[publishComposer.currentIndex]?.id}
				<CarouselSlideEditor
					item={publishComposer.items[publishComposer.currentIndex]}
					{isSimpleText}
					onRemove={() => requestRemoveItem(publishComposer.currentIndex)}
					onEditMedia={() => editMediaItem(publishComposer.currentIndex)}
				/>
			{/key}

			<input
				type="file"
				multiple
				accept="image/jpeg, image/png, image/webp, video/mp4, video/quicktime"
				bind:this={fileInput}
				onchange={handleFileSelect}
				hidden
			/>

			{#if isSimpleText}
				<div class="simple-actions">
					<button type="button" class="btn-add-media" onclick={() => fileInput?.click()}>
						<span class="btn-icon"><Icon name="media.camera" size={16} /></span>
						<span class="btn-text">Ajouter Photo/Vidéo</span>
					</button>
					<button type="button" class="btn-add-text" onclick={addTextPanel}>
						<span class="btn-icon"><Icon name="media.text" size={16} /></span>
						<span class="btn-text">Ajouter panneau texte</span>
					</button>
				</div>
			{/if}

			{#if !isSimpleText}
				<CarouselThumbnailsBar
					bind:currentIndex={publishComposer.currentIndex}
					items={publishComposer.items}
					onMove={move}
					onAddMedia={() => fileInput?.click()}
					onAddText={addTextPanel}
				/>

				<div class="caption-section">
					<MentionSuggestions
						bind:this={captionMentionRef}
						bind:value={publishComposer.caption}
						inputElement={captionRichInputRef?.getElement()}
					/>
					<RichTextInput
						bind:this={captionRichInputRef}
						bind:value={publishComposer.caption}
						placeholder="Ajouter une description (optionnelle)..."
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
				userOwnedIconSets={data.userOwnedIconSets || []}
				userOwnedEmojiSets={data.userOwnedEmojiSets || []}
			/>

			<div class="tags-section">
				<div class="tags-section-header">
					<span class="tags-icon"><Icon name="status.tag" size={16} /></span>
					<span class="tags-title">Tags</span>
				</div>

				<div class="tag-input-row">
					<input
						type="text"
						class="tag-input"
						placeholder="Ajouter un tag"
						bind:value={tagInputValue}
						onkeydown={handleTagKeydown}
					/>
					<button
						type="button"
						class="btn-add-tag"
						onclick={() => addCustomTag(tagInputValue)}
						disabled={!tagInputValue.trim()}
					>
						Ajouter
					</button>
				</div>

				{#if allActiveTags.length > 0}
					<div class="active-tags-list">
						{#each allActiveTags as tag (tag)}
							<span class="active-tag-chip">
								#{tag}
								<button
									type="button"
									class="btn-remove-tag"
									onclick={() => removeTag(tag)}
									aria-label="Supprimer le tag {tag}"
								>
									✕
								</button>
							</span>
						{/each}
					</div>
				{/if}

				<TrendingTagsBar
					tags={data.trendingTags}
					onTagClick={(t: string) => addCustomTag(t)}
					selectedTags={allActiveTags}
				/>
			</div>

			<div class="settings-section">
				<div class="setting-row">
					<span class="label-title">
						<Icon name="status.visibility" size={16} />
						<span>Visibilité</span>
					</span>
					{#key `${publishComposer.activeDraftId ?? 'new'}-${publishComposer.visibility}-${publishComposer.groupId ?? ''}`}
						<VisibilitySelect
							initialVisibility={publishComposer.visibility}
							initialGroupId={publishComposer.groupId}
							onToggle={(newVis, newGroupId) => {
								publishComposer.visibility = newVis;
								publishComposer.groupId = newGroupId || null;
								publishComposer.schedulePersist(true);
							}}
						/>
					{/key}
				</div>

				{#if !isPublicInstance}
					<p class="private-instance-note">
						L'instance étant configurée en mode privé, les nouvelles publications ne peuvent pas
						être publiques.
					</p>
				{:else if page.data.sessionUser?.profileVisibility?.isPublicProfile === false && publishComposer.visibility === 'public'}
					<p class="private-instance-note">
						Votre profil est actuellement privé : ce post public ne sera visible que par vos abonnés
						tant que vous ne repassez pas votre profil en public.
					</p>
				{/if}

				<div class="submit-section">
					<button
						type="submit"
						class="btn-publish"
						disabled={loading ||
							(isSimpleText &&
								!publishComposer.items[0].text.trim() &&
								!attachedIconSet &&
								!attachedEmojiSet)}
					>
						{loading ? 'Publication...' : 'Publier'}
					</button>
				</div>
			</div>
		</form>
	{/if}
</div>

<DraftsModal
	open={isDraftModalOpen}
	{drafts}
	activeDraftId={publishComposer.activeDraftId}
	hasCurrentContent={publishComposer.hasContent}
	isLoadingList={isLoadingDrafts}
	isBusy={isDraftActionBusy || isSavingDraft}
	onClose={() => (isDraftModalOpen = false)}
	onSelectDraft={handleSelectDraft}
	onDeleteDraft={handleDeleteDraft}
/>

<VideoCropModal
	open={videoCropIndex !== null && videoCropItem?.type === 'video'}
	videoUrl={videoCropItem?.url || ''}
	initialCrop={videoCropItem?.videoCrop ?? null}
	initialTrim={videoCropItem?.videoTrim ?? null}
	onCancel={() => (videoCropIndex = null)}
	onApply={handleApplyVideoEdit}
/>

{#if pendingRemoveIndex !== null}
	{@const itemToRemove = publishComposer.items[pendingRemoveIndex]}
	<div
		class="confirm-backdrop"
		role="dialog"
		aria-modal="true"
		aria-label="Confirmer la suppression"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget) pendingRemoveIndex = null;
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape') pendingRemoveIndex = null;
		}}
	>
		<div class="confirm-card">
			<h3>
				{#if itemToRemove?.type === 'image'}
					Supprimer cette image ?
				{:else if itemToRemove?.type === 'video'}
					Supprimer cette vidéo ?
				{:else}
					Supprimer ce panneau ?
				{/if}
			</h3>
			<p>Ce contenu sera retiré de votre publication en cours.</p>
			<div class="confirm-actions">
				<button
					type="button"
					class="btn-confirm-cancel"
					onclick={() => (pendingRemoveIndex = null)}
				>
					Annuler
				</button>
				<button type="button" class="btn-confirm-delete" onclick={confirmRemoveItem}>
					Supprimer
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.publish-wrapper {
		width: 100%;
		background: var(--bg-surface, #ffffff);
		display: flex;
		flex-direction: column;
		flex: 1;
	}

	.mode-tabs {
		display: flex;
		border-bottom: 1px solid var(--border-color, #eaeaea);
		background: var(--bg-surface, #ffffff);
	}
	.mode-tab {
		flex: 1;
		padding: var(--space-3, 12px);
		border: none;
		background: transparent;
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--text-muted, #777);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		transition: all 0.2s ease;
	}
	.mode-tab.active {
		color: var(--primary, #0ea5e9);
		border-bottom-color: var(--primary, #0ea5e9);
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
		color: #dc2626;
		border: 1px solid #fecaca;
	}

	.simple-actions {
		padding: var(--space-4, 16px);
		display: flex;
		gap: 10px;
	}
	.simple-actions button {
		flex: 1;
		padding: var(--space-3, 12px);
		background: var(--bg-default, #f0f0f0);
		border: none;
		border-radius: var(--space-2, 8px);
		font-family: inherit;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text-default, #1a1a1a);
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

	.tags-section {
		padding: var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color, #eaeaea);
	}
	.tags-section-header {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 10px;
	}
	.tags-title {
		font-weight: 600;
		font-size: 0.95rem;
		color: #334155;
	}
	.tags-icon {
		color: #0284c7;
		display: flex;
		align-items: center;
	}
	.tag-input-row {
		display: flex;
		gap: 8px;
		margin-bottom: 10px;
	}
	.tag-input {
		flex: 1;
		padding: 8px 12px;
		border: 1px solid #cbd5e1;
		border-radius: 8px;
		font-size: 0.9rem;
		outline: none;
	}
	.tag-input:focus {
		border-color: #0284c7;
	}
	.btn-add-tag {
		padding: 8px 16px;
		background: #0284c7;
		color: #ffffff;
		border: none;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s;
		white-space: nowrap;
	}
	.btn-add-tag:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.btn-add-tag:not(:disabled):hover {
		background: #0369a1;
	}
	.active-tags-list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 4px 0 10px 0;
	}
	.active-tag-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		border-radius: 14px;
		background: #e0f2fe;
		color: #0369a1;
		font-size: 0.85rem;
		font-weight: 600;
	}
	.btn-remove-tag {
		background: none;
		border: none;
		color: #0284c7;
		font-size: 0.75rem;
		cursor: pointer;
		padding: 0 2px;
		line-height: 1;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.btn-remove-tag:hover {
		color: #ef4444;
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
		color: #334155;
		line-height: 1;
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
	.private-instance-note {
		margin: 6px 0 0 0;
		font-size: 0.82rem;
		color: #eab308;
		line-height: 1.4;
	}
	.alert-box.success {
		background: #ecfdf5;
		color: #065f46;
		border: 1px solid #a7f3d0;
	}
	.confirm-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		z-index: 1000;
	}
	.confirm-card {
		background: #ffffff;
		border-radius: 14px;
		padding: 20px;
		width: 100%;
		max-width: 360px;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2);
	}
	.confirm-card h3 {
		margin: 0 0 8px 0;
		font-size: 1.05rem;
		color: #111827;
	}
	.confirm-card p {
		margin: 0 0 18px 0;
		font-size: 0.9rem;
		color: #4b5563;
		line-height: 1.4;
	}
	.confirm-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
	.btn-confirm-cancel,
	.btn-confirm-delete {
		padding: 8px 14px;
		border-radius: 8px;
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}
	.btn-confirm-cancel {
		background: #ffffff;
		color: #374151;
		border: 1px solid #d1d5db;
	}
	.btn-confirm-delete {
		background: #dc2626;
		color: #ffffff;
		border: 1px solid #dc2626;
	}
</style>
