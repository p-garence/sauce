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
	import type { AssetPackSummary, EmojiPackPayload, IconPackPayload } from '#lib/assets/types.ts';
	import type {
		EmojiItem,
		EmojiSet,
		IconSet,
		PostDraftDetail,
		PostDraftSummary,
		PostVisibility,
		TrendingTagItem
	} from '#lib/types/index.ts';
	import { publishComposer } from '#lib/client/stores/publishComposerState.svelte.ts';
	import {
		computeActiveTags,
		createPostEditorController,
		extractHashtagsFromPost
	} from '#lib/client/stores/postEditor.svelte.ts';
	import {
		shouldUseBackgroundPublish,
		startBackgroundPublish
	} from '#lib/client/stores/backgroundPublish.svelte.ts';
	import { clearProfileState } from '#lib/client/stores/profileMemory.svelte.ts';
	import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';
	import TopNav from '#lib/components/navigation/TopNav.svelte';
	import VisibilitySelect from '#lib/components/post/VisibilitySelect.svelte';
	import MentionSuggestions from '#lib/components/ui/MentionSuggestions.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import AttachedAssetPicker from '#lib/components/post/editor/AttachedAssetPicker.svelte';
	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import RichTextInput from '#lib/components/ui/RichTextInput.svelte';
	import CarouselSlideEditor from '#lib/components/post/editor/CarouselSlideEditor.svelte';
	import CarouselThumbnailsBar from '#lib/components/post/editor/CarouselThumbnailsBar.svelte';
	import PostTagsEditor from '#lib/components/post/editor/PostTagsEditor.svelte';
	import DraftToolbar from '#lib/components/post/editor/DraftToolbar.svelte';

	let draftsModalPromise: Promise<
		typeof import('#lib/components/post/editor/DraftsModal.svelte')
	> | null = null;
	let videoCropModalPromise: Promise<
		typeof import('#lib/components/post/editor/VideoCropModal.svelte')
	> | null = null;
	let storyCreatorPromise: Promise<
		typeof import('#lib/components/stories/StoryCreator.svelte')
	> | null = null;

	function loadDraftsModal() {
		return (draftsModalPromise ??= import('#lib/components/post/editor/DraftsModal.svelte'));
	}
	function loadVideoCropModal() {
		return (videoCropModalPromise ??= import('#lib/components/post/editor/VideoCropModal.svelte'));
	}
	function loadStoryCreator() {
		return (storyCreatorPromise ??= import('#lib/components/stories/StoryCreator.svelte'));
	}

	interface Props {
		form?: { message?: string };
		data: {
			trendingTags?: TrendingTagItem[];
			initialPack?: AssetPackSummary | null;
			userOwnedAssetPacks?: AssetPackSummary[];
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

	const postEditor = createPostEditorController({
		getItems: () => publishComposer.items,
		setItems: (next) => {
			publishComposer.items = next;
		},
		getCurrentIndex: () => publishComposer.currentIndex,
		setCurrentIndex: (next) => {
			publishComposer.currentIndex = next;
		},
		getMaxMediaSizeMb: () => page.data.instanceSettings?.mediaSettings?.maxMediaSizeMb || 1000,
		setErrorMessage: (msg) => {
			errorMessage = msg;
		},
		onMutate: () => publishComposer.schedulePersist(true)
	});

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

	// Synchronisation du pack d'icônes/émojis sélectionné avec le store
	let attachedIconSet = $state<IconSet | null>(
		untrack(() => (data.initialPack?.kind === 'icon' ? packToIconSet(data.initialPack) : null))
	);

	let attachedEmojiSet = $state<EmojiSet | null>(
		untrack(() => (data.initialPack?.kind === 'emoji' ? packToEmojiSet(data.initialPack) : null))
	);

	function syncPacksFromStore() {
		const iconId = publishComposer.attachedIconSetId;
		attachedIconSet = iconId
			? mergedOwnedIconSets.find((s) => s.id === iconId) ||
				(data.initialPack?.kind === 'icon' && data.initialPack.id === iconId
					? packToIconSet(data.initialPack)
					: null)
			: null;

		const emojiId = publishComposer.attachedEmojiSetId;
		attachedEmojiSet = emojiId
			? mergedOwnedEmojiSets.find((s) => s.id === emojiId) ||
				(data.initialPack?.kind === 'emoji' && data.initialPack.id === emojiId
					? packToEmojiSet(data.initialPack)
					: null)
			: null;
	}

	onMount(async () => {
		await publishComposer.initForUser(data.sessionUser.id, defaultVisibility);

		if (data.initialPack?.kind === 'icon') {
			publishComposer.attachedIconSetId = data.initialPack.id;
			publishComposer.attachedEmojiSetId = null;
			publishComposer.schedulePersist(true);
		} else if (data.initialPack?.kind === 'emoji') {
			publishComposer.attachedEmojiSetId = data.initialPack.id;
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

	let detectedTagsFromText = $derived(
		extractHashtagsFromPost(publishComposer.items, publishComposer.caption, isSimpleText)
	);
	let allActiveTags = $derived(
		computeActiveTags(publishComposer.customTags, detectedTagsFromText, publishComposer.removedTags)
	);

	async function refreshDraftsList() {
		isLoadingDrafts = true;
		try {
			const res = await fetch(resolve('api/drafts'));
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
			formData.set('attachedPackId', attachedIconSet?.id || attachedEmojiSet?.id || '');
			formData.set('customTags', JSON.stringify(publishComposer.customTags));
			formData.set('removedTags', JSON.stringify(publishComposer.removedTags));
			formData.set('layout', JSON.stringify(layout));

			for (const file of files) {
				formData.append('media', file);
			}

			const res = await fetch(resolve('api/drafts'), { method: 'POST', body: formData });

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

			const res = await fetch(resolve(`api/drafts/${draftId}`));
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
			const res = await fetch(resolve(`api/drafts/${draftId}`), { method: 'DELETE' });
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
			class={['mode-tab', { active: publishMode === 'post' }]}
			onclick={() => (publishMode = 'post')}
		>
			Post
		</button>

		<button
			type="button"
			class={['mode-tab', { active: publishMode === 'story' }]}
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
		{#await loadStoryCreator() then { default: StoryCreator }}
			<StoryCreator />
		{/await}
	{:else}
		<form
			method="POST"
			enctype="multipart/form-data"
			{@attach enhance(({ formData, cancel }) => {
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
				formData.set('attachedPackId', attachedIconSet?.id || attachedEmojiSet?.id || '');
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
					void goto(resolve('flux'));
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
			})}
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
					onEditMedia={() => postEditor.editMediaItem(publishComposer.currentIndex)}
				/>
			{/key}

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
						<span class="btn-text">Ajouter Photo/Vidéo</span>
					</button>
					<button type="button" class="btn-add-text" onclick={postEditor.addTextPanel}>
						<span class="btn-icon"><Icon name="media.text" size={16} /></span>
						<span class="btn-text">Ajouter panneau texte</span>
					</button>
				</div>
			{/if}

			{#if !isSimpleText}
				<CarouselThumbnailsBar
					bind:currentIndex={publishComposer.currentIndex}
					items={publishComposer.items}
					onMove={postEditor.move}
					onAddMedia={() => fileInput?.click()}
					onAddText={postEditor.addTextPanel}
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
				userOwnedIconSets={mergedOwnedIconSets}
				userOwnedEmojiSets={mergedOwnedEmojiSets}
			/>

			<PostTagsEditor
				bind:customTags={publishComposer.customTags}
				bind:removedTags={publishComposer.removedTags}
				activeTags={allActiveTags}
				trendingTags={data.trendingTags}
			/>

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

{#if isDraftModalOpen}
	{#await loadDraftsModal() then { default: DraftsModal }}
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
	{/await}
{/if}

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

{#if pendingRemoveIndex !== null}
	{const itemToRemove = $derived(publishComposer.items[pendingRemoveIndex])}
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
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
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
		background: var(--success-soft);
		color: #065f46;
		border: 1px solid var(--success-border);
	}
	.confirm-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		z-index: var(--z-modal);
	}
	.confirm-card {
		background: var(--bg-surface);
		border-radius: 14px;
		padding: 20px;
		width: 100%;
		max-width: 360px;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2);
	}
	.confirm-card h3 {
		margin: 0 0 8px 0;
		font-size: 1.05rem;
		color: var(--text-primary);
	}
	.confirm-card p {
		margin: 0 0 18px 0;
		font-size: 0.9rem;
		color: var(--text-secondary);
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
		background: var(--bg-surface);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
	}
	.btn-confirm-delete {
		background: var(--danger-hover);
		color: #ffffff;
		border: 1px solid #dc2626;
	}
</style>
