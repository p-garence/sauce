<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { emojiStore } from '#lib/client/stores/emojiStore.svelte.ts';
	import { getAssetPackConfig } from '#lib/assets/registry.ts';
	import type { AssetPackSummary } from '#lib/assets/types.ts';
	import { setPackActive, toggleLikePack, toggleSavePack } from '#lib/client/api/assetPacksApi.ts';
	import type { AttachedAssetPack } from '#lib/types/index.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Pack unifié attaché au post */
		pack: AttachedAssetPack;
		/** Identifiant du post parent (utile pour matérialiser les posts fédérés éphémères `fed:...`) */
		postId?: string;
		/** Nom d'utilisateur de l'auteur du post */
		authorUsername?: string;
		/** Identifiant de l'auteur du post */
		postAuthorId?: string;
	}

	let { pack, postId, authorUsername, postAuthorId }: Props = $props();

	let effectiveConfig = $derived(getAssetPackConfig(pack.kind));
	let effectiveTypeClass = $derived<'icon_set' | 'emoji_set'>(
		pack.kind === 'icon' ? 'icon_set' : 'emoji_set'
	);

	let materializedPackId = $state<string | null>(null);
	let effectivePackId = $derived(materializedPackId ?? pack.id);

	let isSaving = $state(false);
	let isActivating = $state(false);
	let isLiking = $state(false);
	let savedOverride = $state<boolean | null>(null);
	let activeOverride = $state<boolean | null>(null);
	let likedOverride = $state<boolean | null>(null);
	let likesCountOverride = $state<number | null>(null);

	let isSaved = $derived(savedOverride ?? Boolean(pack.isSaved));
	let isLiked = $derived(likedOverride ?? Boolean(pack.isLiked));
	let likesCount = $derived(likesCountOverride ?? pack.likesCount ?? 0);

	// Réactivité en temps réel pour le pack d'icônes actif
	let isRealtimeActiveIcon = $derived(
		pack.kind === 'icon' &&
			Boolean(effectivePackId) &&
			iconTheme.activeIconSetId === effectivePackId
	);

	let isActive = $derived(
		activeOverride ?? (pack.kind === 'icon' ? isRealtimeActiveIcon : Boolean(pack.isActive))
	);
	let currentUserId = $derived(page.data.sessionUser?.id);
	let isOwn = $derived(
		Boolean(
			currentUserId &&
			(pack.ownerId === currentUserId || postAuthorId === currentUserId) &&
			!pack.isDeletedByOwner
		)
	);

	let creatorUsername = $derived(pack.owner?.username || authorUsername || '');

	let previewItems = $derived.by<{ key: string; url: string; title: string }[]>(() => {
		const urls = effectiveConfig.extractPreviews(pack.payload as never, 16);
		return urls.map((u, idx) => ({ key: `${pack.id}-${idx}`, url: u, title: pack.name }));
	});

	/**
	 * Si la carte provient d'un post fédéré éphémère (`fed:...`), matérialise le post et son pack
	 * sur l'instance locale avant d'exécuter une interaction (like, sauvegarde, activation).
	 */
	async function ensureLocalPackId(): Promise<string> {
		if (materializedPackId) return materializedPackId;
		if (!postId || !postId.startsWith('fed:')) return pack.id;

		const res = await fetch('/api/federation/materialize', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ postId })
		});

		const data = (await res.json().catch(() => ({}))) as {
			attachedPackId?: string | null;
			error?: string;
		};

		if (!res.ok || !data.attachedPackId) {
			throw new Error(data.error || t('feed.assetCard.fetchRemoteError'));
		}
		materializedPackId = data.attachedPackId;
		return data.attachedPackId;
	}

	async function handleToggleLike() {
		if (!page.data.sessionUser) {
			goto(resolve('login'));
			return;
		}
		isLiking = true;
		try {
			const targetId = await ensureLocalPackId();
			const res = await toggleLikePack(pack.kind, targetId);
			likedOverride = res.isLiked;
			likesCountOverride = res.likesCount;
		} catch (err) {
			console.error('Erreur like pack:', err);
		} finally {
			isLiking = false;
		}
	}

	async function handleToggleSave() {
		if (!page.data.sessionUser) {
			goto(resolve('login'));
			return;
		}
		isSaving = true;
		try {
			const targetId = await ensureLocalPackId();
			const data = await toggleSavePack(pack.kind, targetId);
			savedOverride = data.isSaved;
			if (!data.isSaved) {
				activeOverride = false;
				if (pack.kind === 'icon' && iconTheme.activeIconSetId === targetId) {
					iconTheme.revertToDefault();
				} else if (pack.kind === 'emoji') {
					emojiStore.loadActiveEmojis();
				}
			}
		} catch (err) {
			alert(err instanceof Error ? err.message : t('feed.assetCard.saveError'));
		} finally {
			isSaving = false;
		}
	}

	async function handleToggleActivate() {
		if (!page.data.sessionUser) {
			goto(resolve('login'));
			return;
		}
		isActivating = true;
		const willActivate = !isActive;
		try {
			const targetId = await ensureLocalPackId();
			await setPackActive(pack.kind, targetId, willActivate);
			activeOverride = willActivate;
			if (willActivate) savedOverride = true;

			if (pack.kind === 'icon') {
				if (willActivate) {
					iconTheme.applyAssetPack({ ...pack, id: targetId } as AssetPackSummary<'icon'>);
				} else {
					iconTheme.revertToDefault();
				}
			} else if (pack.kind === 'emoji') {
				emojiStore.loadActiveEmojis();
			}
		} catch (err) {
			alert(err instanceof Error ? err.message : t('feed.assetCard.activateError'));
		} finally {
			isActivating = false;
		}
	}
</script>

<!--
  @component AssetPostCard
  @domain post
  @description Carte interactive de publication partageant un Asset Pack (icônes, émojis, etc.) avec matérialisation à la volée pour les posts fédérés éphémères.
  @responsibilities
    - Afficher l'aperçu du pack attaché à une publication (vignettes, titre, description, auteur)
    - Matérialiser à la volée un post fédéré éphémère (`fed:...`) au premier clic (sauvegarde, activation, like)
    - Appeler l'API unifiée `/api/asset-packs/[kind]/[id]/[action]` et synchroniser les stores locaux
-->

<div class="asset-post-card">
	<div class="asset-post-header">
		<div class="asset-badge-row">
			<span class="asset-type-badge {effectiveTypeClass}">
				<Icon name={pack.kind === 'icon' ? 'status.palette' : 'status.tag'} size={15} />
				<span>{t('feed.assetCard.packBadge', { label: effectiveConfig.label })}</span>
			</span>
			{#if creatorUsername}
				<a
					href={resolve(`profil/${encodeURIComponent(creatorUsername)}`)}
					class="asset-post-creator"
				>
					{t('feed.assetCard.byCreator', {
						handle: formatUserHandle(creatorUsername, page.url.host)
					})}
				</a>
			{/if}
		</div>

		<div class="asset-post-title-row">
			<h4 class="asset-post-title">{pack.name}</h4>
		</div>

		{#if pack.description}
			<p class="asset-post-desc">{pack.description}</p>
		{/if}
	</div>

	<div class="asset-preview-grid">
		{#each previewItems as item (item.key)}
			<div class="asset-preview-item" title={item.title}>
				<img src={item.url} alt={item.title} class="asset-preview-img" />
			</div>
		{/each}
	</div>

	<div class="asset-post-actions">
		{#if !pack.isDeletedByOwner}
			<button
				type="button"
				class={['btn-asset-like', { liked: isLiked }]}
				aria-pressed={isLiked}
				disabled={isLiking}
				onclick={handleToggleLike}
			>
				{#if isLiking}
					...
				{:else}
					{isLiked ? '♥' : '♡'}
					{likesCount}
				{/if}
			</button>
		{/if}

		{#if pack.isDeletedByOwner && !isSaved}
			<span class="btn-asset-deleted">{t('feed.assetCard.deletedByOwner')}</span>
		{:else}
			{#if !isOwn}
				<button
					type="button"
					class={['btn-asset-save', { saved: isSaved }]}
					disabled={isSaving}
					onclick={handleToggleSave}
				>
					{#if isSaving}
						{t('common.status.loading')}
					{:else if isSaved}
						{t('feed.assetCard.inLibrary')}
					{:else}
						{t('feed.assetCard.addToLibrary')}
					{/if}
				</button>
			{/if}

			{#if isActive}
				<button
					type="button"
					class="btn-asset-deactivate"
					disabled={isActivating}
					onclick={handleToggleActivate}
				>
					{isActivating ? t('common.status.loading') : t('feed.assetCard.deactivate')}
				</button>
			{:else}
				<button
					type="button"
					class="btn-asset-activate"
					disabled={isActivating}
					onclick={handleToggleActivate}
				>
					{isActivating ? t('common.status.loading') : t('feed.assetCard.activate')}
				</button>
			{/if}
		{/if}
	</div>
</div>

<style>
	.asset-post-card {
		margin: 0 16px 12px;
		padding: 16px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.asset-post-header {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.asset-badge-row {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.asset-type-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 9px;
		border-radius: var(--radius-full);
		font-size: 0.75rem;
		font-weight: 700;
	}

	.asset-type-badge.icon_set {
		background: var(--accent-soft, rgba(59, 130, 246, 0.12));
		color: var(--accent-hover, var(--accent));
	}

	.asset-type-badge.emoji_set {
		background: var(--bg-surface-hover);
		color: var(--text-primary);
	}

	.asset-post-creator {
		font-size: 0.8rem;
		color: var(--text-muted);
		text-decoration: none;
	}

	.asset-post-creator:hover {
		text-decoration: underline;
	}

	.asset-post-title {
		margin: 2px 0 0;
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.asset-post-desc {
		margin: 0;
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.asset-preview-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 10px;
		background: var(--bg-surface);
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
	}

	.asset-preview-item {
		width: 32px;
		height: 32px;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.asset-preview-img {
		max-width: 28px;
		max-height: 28px;
		object-fit: contain;
	}

	.asset-post-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.btn-asset-like {
		padding: 7px 12px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
	}

	.btn-asset-like.liked {
		color: var(--danger-hover);
		border-color: var(--danger-border);
	}

	.btn-asset-save,
	.btn-asset-activate,
	.btn-asset-deactivate {
		padding: 7px 14px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
	}

	.btn-asset-save {
		background: var(--bg-surface);
		color: var(--text-primary);
		border-color: var(--border-strong);
	}

	.btn-asset-save.saved {
		color: var(--accent-hover, var(--accent));
		border-color: var(--accent);
	}

	.btn-asset-activate {
		background: var(--accent);
		color: var(--text-on-accent);
	}

	.btn-asset-deactivate {
		background: var(--bg-surface);
		color: var(--text-secondary);
		border-color: var(--border-strong);
	}

	.btn-asset-deleted {
		font-size: 0.82rem;
		color: var(--text-muted);
		font-style: italic;
	}

	button:disabled {
		opacity: 0.65;
		cursor: wait;
	}
</style>
