<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { page } from '$app/state';
	import type { IconId } from '#lib/icons/types.ts';
	import type { AssetPackSummary, IconPackPayload } from '#lib/assets/types.ts';
	import type { IconSet } from '#lib/types/index.ts';
	import {
		createPack,
		deletePack,
		fetchPackLibrary,
		setPackActive,
		toggleLikePack,
		toggleSavePack,
		updatePack
	} from '#lib/client/api/assetPacksApi.ts';
	import AssetLibraryTabs from './assets/AssetLibraryTabs.svelte';
	import AssetPackCard from './assets/AssetPackCard.svelte';
	import IconItemEditModal from './icons/IconItemEditModal.svelte';
	import IconSetEditorModal from './icons/IconSetEditorModal.svelte';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';

	let instanceSettings = $derived(page.data.instanceSettings);
	let allowedBuiltinPacks = $derived(
		(instanceSettings?.allowedBuiltinIconPacks as string[]) || ['lucide', 'original']
	);

	interface IconEntry {
		id: IconId;
		label: string;
	}

	const icons = $derived<IconEntry[]>([
		// 1. Navigation
		{ id: 'nav.feed', label: t('settings.icons.names.navFeed') },
		{ id: 'nav.publish', label: t('settings.icons.names.navPublish') },
		{ id: 'nav.chat', label: t('settings.icons.names.navChat') },
		{ id: 'nav.explore', label: t('settings.icons.names.navExplore') },
		{ id: 'nav.notifications', label: t('settings.icons.names.navNotifications') },
		{ id: 'nav.settings', label: t('settings.icons.names.navSettings') },

		// 2. Actions
		{ id: 'action.like', label: t('settings.icons.names.actionLike') },
		{ id: 'action.like_outline', label: t('settings.icons.names.actionLikeOutline') },
		{ id: 'action.comment', label: t('settings.icons.names.actionComment') },
		{ id: 'action.menu', label: t('settings.icons.names.actionMenu') },
		{ id: 'action.edit', label: t('settings.icons.names.actionEdit') },
		{ id: 'action.delete', label: t('settings.icons.names.actionDelete') },
		{ id: 'action.close', label: t('settings.icons.names.actionClose') },
		{ id: 'action.back', label: t('settings.icons.names.actionBack') },
		{ id: 'action.search', label: t('settings.icons.names.actionSearch') },
		{ id: 'action.add', label: t('settings.icons.names.actionAdd') },
		{ id: 'action.check', label: t('settings.icons.names.actionCheck') },
		{ id: 'action.copy_link', label: t('settings.icons.names.actionCopyLink') },
		{ id: 'action.message', label: t('settings.icons.names.actionMessage') },
		{ id: 'action.up', label: t('settings.icons.names.actionUp') },
		{ id: 'action.mic', label: t('settings.icons.names.actionMic') },

		// 3. Médias
		{ id: 'media.camera', label: t('settings.icons.names.mediaCamera') },
		{ id: 'media.image', label: t('settings.icons.names.mediaImage') },
		{ id: 'media.video', label: t('settings.icons.names.mediaVideo') },
		{ id: 'media.carousel', label: t('settings.icons.names.mediaCarousel') },
		{ id: 'media.text', label: t('settings.icons.names.mediaText') },
		{ id: 'media.prev', label: t('settings.icons.names.mediaPrev') },
		{ id: 'media.next', label: t('settings.icons.names.mediaNext') },

		// 4. Statuts
		{ id: 'status.mute', label: t('settings.icons.names.statusMute') },
		{ id: 'status.visibility', label: t('settings.icons.names.statusVisibility') },
		{ id: 'status.lock', label: t('settings.icons.names.statusLock') },
		{ id: 'status.tag', label: t('settings.icons.names.statusTag') },
		{ id: 'status.palette', label: t('settings.icons.names.statusPalette') },
		{ id: 'status.users', label: t('settings.icons.names.statusUsers') },
		{ id: 'status.time', label: t('settings.icons.names.statusTime') }
	]);

	let activeModalIcon = $state<IconEntry | null>(null);

	// Bibliothèque
	let ownedSets = $state<IconSet[]>([]);
	let savedSets = $state<IconSet[]>([]);
	let allowedCommunitySets = $state<IconSet[]>(
		untrack(() => (instanceSettings?.allowedCustomIconSets as IconSet[]) || [])
	);
	let activeServerSetId = $state<string | null>(null);
	let isLoadingLibrary = $state(true);
	let libraryTab = $state<'owned' | 'saved'>('owned');

	// États actifs
	let isCustomActive = $derived(iconTheme.pack === 'sauce' && !iconTheme.activeIconSetId);
	let isLucideActive = $derived(iconTheme.pack === 'lucide' && !iconTheme.activeIconSetId);
	let isOriginalActive = $derived(iconTheme.pack === 'original' && !iconTheme.activeIconSetId);
	let hasModifiedCustomIcons = $derived(Object.keys(iconTheme.customIcons || {}).length > 0);

	// Formulaire de sauvegarde / création / édition
	let editingSetId = $state<string | null>(null);
	let newSetName = $state('');
	let newSetDescription = $state('');

	function resetForm() {
		editingSetId = null;
		newSetName = '';
		newSetDescription = '';
	}

	async function selectLucide() {
		resetForm();
		if (activeServerSetId || iconTheme.activeIconSetId) {
			await handleDeactivateActiveSet();
		}
		iconTheme.setPack('lucide');
	}

	async function selectOriginal() {
		resetForm();
		if (activeServerSetId || iconTheme.activeIconSetId) {
			await handleDeactivateActiveSet();
		}
		iconTheme.setPack('original');
	}

	async function selectCustom() {
		resetForm();
		if (activeServerSetId || iconTheme.activeIconSetId) {
			await handleDeactivateActiveSet();
		}
		iconTheme.setPack('sauce');
	}

	async function handleSelectCommunitySet(set: IconSet) {
		resetForm();
		if (activeServerSetId === set.id || iconTheme.activeIconSetId === set.id) {
			await handleDeactivateActiveSet();
		} else {
			await handleActivateSet(set);
		}
	}

	let likedPackIds = $state<string[]>([]);
	let packLikesCount = $state<Record<string, number>>({});

	function toIconSet(pack: AssetPackSummary<'icon'>): IconSet {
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

	async function loadLibrary() {
		isLoadingLibrary = true;
		try {
			const data = await fetchPackLibrary('icon');
			ownedSets = data.owned.map(toIconSet);
			savedSets = data.saved.map(toIconSet);
			allowedCommunitySets = data.instanceDefaults.map(toIconSet);
			activeServerSetId = data.activeIds[0] ?? null;
			likedPackIds = data.likedIds;

			const likesMap: Record<string, number> = {};
			for (const p of [...data.owned, ...data.saved, ...data.instanceDefaults]) {
				likesMap[p.id] = p.likesCount;
			}
			packLikesCount = likesMap;

			if (activeServerSetId) {
				const activeSet = [...ownedSets, ...savedSets, ...allowedCommunitySets].find(
					(s) => s.id === activeServerSetId
				);
				if (activeSet) {
					iconTheme.applyServerIconSet({
						id: activeSet.id,
						name: activeSet.name,
						icons: activeSet.icons,
						fallback: activeSet.fallback
					});
				}
			}
		} catch (err) {
			console.error('Erreur chargement bibliothèque', err);
		} finally {
			isLoadingLibrary = false;
		}
	}

	onMount(() => {
		loadLibrary();
	});

	async function handleActivateSet(set: IconSet) {
		resetForm();
		try {
			await setPackActive('icon', set.id, true);
			activeServerSetId = set.id;
			iconTheme.applyServerIconSet({
				id: set.id,
				name: set.name,
				icons: set.icons,
				fallback: set.fallback
			});
			await loadLibrary();
		} catch (err) {
			console.error('Erreur activation set', err);
		}
	}

	async function handleDeactivateActiveSet() {
		const targetId = activeServerSetId || iconTheme.activeIconSetId || ownedSets[0]?.id;
		resetForm();
		if (!targetId) {
			activeServerSetId = null;
			iconTheme.revertToDefault();
			return;
		}
		try {
			await setPackActive('icon', targetId, false);
			activeServerSetId = null;
			iconTheme.revertToDefault();
			await loadLibrary();
		} catch (err) {
			console.error('Erreur désactivation set', err);
		}
	}

	async function handleSaveSet(payload: { name: string; description?: string }) {
		const currentCustomMap = iconTheme.customIcons || {};
		if (Object.keys(currentCustomMap).length === 0) {
			throw new Error(t('settings.icons.saveMinOneError'));
		}

		const body = {
			name: payload.name,
			description: payload.description,
			payload: {
				icons: currentCustomMap,
				fallback: iconTheme.fallback
			}
		};

		const savedPack = editingSetId
			? await updatePack('icon', editingSetId, body)
			: await createPack('icon', body);

		// Basculer immédiatement sur l'onglet "Mes packs" pour voir le pack créé
		libraryTab = 'owned';
		resetForm();

		// Activer immédiatement le pack sauvegardé pour l'utilisateur
		if (savedPack && savedPack.id) {
			activeServerSetId = savedPack.id;
			iconTheme.applyAssetPack(savedPack);
		}

		await loadLibrary();
	}

	async function handleLoadIntoEditor(set: IconSet) {
		editingSetId = set.id;
		newSetName = set.name;
		newSetDescription = set.description || '';

		iconTheme.setPack('sauce');
		iconTheme.customIcons = { ...(set.icons || {}) };
		await tick();
	}

	async function handleDeleteSet(set: IconSet) {
		if (!confirm(t('settings.icons.deleteConfirm', { name: set.name }))) return;

		try {
			await deletePack('icon', set.id);
			if (activeServerSetId === set.id) {
				activeServerSetId = null;
				iconTheme.revertToDefault();
			}
			if (editingSetId === set.id) {
				resetForm();
			}
			await loadLibrary();
		} catch (err) {
			console.error('Erreur suppression set', err);
		}
	}

	async function handleRemoveSaved(set: IconSet) {
		try {
			await toggleSavePack('icon', set.id);
			if (activeServerSetId === set.id) {
				activeServerSetId = null;
				iconTheme.revertToDefault();
			}
			await loadLibrary();
		} catch (err) {
			console.error('Erreur retrait set sauvegardé', err);
		}
	}

	async function handleToggleLikeSet(set: IconSet) {
		try {
			const res = await toggleLikePack('icon', set.id);
			packLikesCount = { ...packLikesCount, [set.id]: res.likesCount };
			likedPackIds = res.isLiked
				? Array.from(new Set([...likedPackIds, set.id]))
				: likedPackIds.filter((id) => id !== set.id);
		} catch (err) {
			console.error('Erreur like pack icônes', err);
		}
	}

	async function handleFileSelected(e: Event) {
		const target = e.target as HTMLInputElement;
		const file = target.files?.[0];
		if (!file || !activeModalIcon) return;

		try {
			const formData = new FormData();
			formData.append('file', file);

			const res = await fetch('/api/upload', { method: 'POST', body: formData });
			const data = await res.json();

			if (!res.ok || !data.success || !data.media?.[0]?.url) {
				throw new Error(data.message || t('settings.icons.uploadError'));
			}

			const uploadedUrl = data.media[0].url;
			iconTheme.setCustomIcon(activeModalIcon.id, uploadedUrl);

			if (iconTheme.pack !== 'sauce') {
				iconTheme.setPack('sauce');
			}
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : t('settings.icons.uploadFallbackError');
			alert(msg);
		} finally {
			target.value = '';
			activeModalIcon = null;
		}
	}

	function handleReset(iconId: IconId) {
		iconTheme.removeCustomIcon(iconId);
		activeModalIcon = null;
	}
</script>

<!--
  @component SettingsIcons
  @domain settings/icons
  @description Panneau de gestion des thèmes d'icônes du système et des packs personnalisés.
  @responsibilities
    - Sélectionner le pack actif (vectoriel Lucide, emojis originaux, packs commu, thème personnalisé)
    - Configurer le repli (fallback)
    - Éditer et composer un pack d'icônes personnalisé (mosaïque, téléversement de SVG/images)
    - Présenter la bibliothèque des packs créés et sauvegardés
-->

<div class="settings-icons-container">
	<!-- Bannière de pack actif -->
	{#if activeServerSetId || iconTheme.activeIconSetName}
		<div class="active-pack-banner">
			<div class="banner-info">
				<span class="banner-badge">{t('settings.icons.activeBannerBadge')}</span>
				<strong>{iconTheme.activeIconSetName || t('settings.icons.customPackFallback')}</strong>
			</div>
			<button type="button" class="btn-deactivate-banner" onclick={handleDeactivateActiveSet}>
				{t('settings.icons.deactivateBanner')}
			</button>
		</div>
	{/if}

	<SettingsCard title={t('settings.icons.themeCardTitle')}>
		<div class="theme-options-column">
			{#if allowedBuiltinPacks.includes('lucide')}
				<button
					type="button"
					class={['theme-option', { active: isLucideActive }]}
					onclick={selectLucide}
				>
					<span class={['radio-indicator', { checked: isLucideActive }]}></span>
					<span class="theme-name">{t('settings.icons.packVector')}</span>
				</button>
			{/if}

			{#if allowedBuiltinPacks.includes('original')}
				<button
					type="button"
					class={['theme-option', { active: isOriginalActive }]}
					onclick={selectOriginal}
				>
					<span class={['radio-indicator', { checked: isOriginalActive }]}></span>
					<span class="theme-name">{t('settings.icons.packEmojis')}</span>
				</button>
			{/if}

			<!-- Packs de la communauté autorisés par l'instance -->
			{#each allowedCommunitySets as set (set.id)}
				{const isSetSelected = $derived(
					activeServerSetId === set.id || iconTheme.activeIconSetId === set.id
				)}
				<button
					type="button"
					class={['theme-option', { active: isSetSelected }]}
					onclick={() => handleSelectCommunitySet(set)}
				>
					<span class={['radio-indicator', { checked: isSetSelected }]}></span>
					<span class="theme-name">
						<span>{set.name}</span>
						<span class="community-pill">{t('settings.icons.communityPill')}</span>
						{#if set.owner?.username}
							<small class="community-author">
								{t('settings.icons.byAuthor', {
									author: formatUserHandle(set.owner.username, page.url.host)
								})}
							</small>
						{/if}
					</span>
				</button>
			{/each}

			<button
				type="button"
				class={['theme-option', { active: isCustomActive }]}
				onclick={selectCustom}
			>
				<span class={['radio-indicator', { checked: isCustomActive }]}></span>
				<span class="theme-name">{t('settings.icons.packCustom')}</span>
			</button>
		</div>

		{#if isCustomActive || editingSetId}
			<div class="fallback-section">
				<span class="fallback-title">{t('settings.icons.fallbackLabel')}</span>
				<div class="fallback-options">
					{#if allowedBuiltinPacks.includes('lucide')}
						<button
							type="button"
							class={['fallback-btn', { active: iconTheme.fallback === 'lucide' }]}
							onclick={() => iconTheme.setFallback('lucide')}
						>
							{t('settings.icons.packVector')}
						</button>
					{/if}
					{#if allowedBuiltinPacks.includes('original')}
						<button
							type="button"
							class={['fallback-btn', { active: iconTheme.fallback === 'original' }]}
							onclick={() => iconTheme.setFallback('original')}
						>
							{t('settings.icons.packEmojis')}
						</button>
					{/if}
				</div>
			</div>
		{/if}
	</SettingsCard>

	<!-- Prévisualisation & Édition : affiché uniquement en mode Custom ou lors de l'édition d'un pack -->
	{#if isCustomActive || editingSetId}
		<IconSetEditorModal
			{icons}
			{editingSetId}
			initialName={newSetName}
			initialDescription={newSetDescription}
			{hasModifiedCustomIcons}
			onSelectIcon={(item) => (activeModalIcon = item)}
			onSave={handleSaveSet}
			onCancel={resetForm}
		/>
	{/if}

	<!-- Bibliothèque de packs -->
	<SettingsCard title={t('settings.icons.libraryTitle')}>
		{#if isLoadingLibrary}
			<p class="loading-hint">{t('settings.icons.libraryLoading')}</p>
		{:else}
			<AssetLibraryTabs
				activeTab={libraryTab}
				ownedCount={ownedSets.length}
				savedCount={savedSets.length}
				itemLabel={t('settings.icons.libraryItemLabelPlural')}
				onTabChange={(tab) => (libraryTab = tab)}
			/>

			{#if libraryTab === 'owned'}
				{#if ownedSets.length === 0}
					<p class="empty-hint">{t('settings.icons.ownedEmpty')}</p>
				{:else}
					<div class="packs-list">
						{#each ownedSets as set (set.id)}
							{const iconCount = $derived(Object.keys(set.icons || {}).length)}
							<AssetPackCard
								id={set.id}
								name={set.name}
								description={set.description}
								itemCount={iconCount}
								itemLabel={t('settings.icons.libraryItemLabelSingular')}
								previews={Object.values(set.icons || {})}
								isActive={activeServerSetId === set.id}
								isEditing={editingSetId === set.id}
								isPublished={set.isPublished}
								isOwned={true}
								likesCount={packLikesCount[set.id] ?? 0}
								isLiked={likedPackIds.includes(set.id)}
								onLike={() => handleToggleLikeSet(set)}
								onActivate={() => handleActivateSet(set)}
								onDeactivate={handleDeactivateActiveSet}
								onEdit={() => handleLoadIntoEditor(set)}
								onPublish={() => goto(resolve(`publier?packId=${set.id}`))}
								onDelete={() => handleDeleteSet(set)}
							/>
						{/each}
					</div>
				{/if}
			{:else if savedSets.length === 0}
				<p class="empty-hint">
					{t('settings.icons.savedEmpty')}
				</p>
			{:else}
				<div class="packs-list">
					{#each savedSets as set (set.id)}
						{const iconCount = $derived(Object.keys(set.icons || {}).length)}
						<AssetPackCard
							id={set.id}
							name={set.name}
							description={set.description}
							itemCount={iconCount}
							itemLabel={t('settings.icons.libraryItemLabelSingular')}
							previews={Object.values(set.icons || {})}
							isActive={activeServerSetId === set.id}
							isOwned={false}
							likesCount={packLikesCount[set.id] ?? 0}
							isLiked={likedPackIds.includes(set.id)}
							onLike={() => handleToggleLikeSet(set)}
							onActivate={() => handleActivateSet(set)}
							onDeactivate={handleDeactivateActiveSet}
							onRemoveSaved={() => handleRemoveSaved(set)}
						/>
					{/each}
				</div>
			{/if}
		{/if}
	</SettingsCard>
</div>

<!-- Modal d'édition d'une icône -->
{#if activeModalIcon}
	<IconItemEditModal
		icon={activeModalIcon}
		onClose={() => (activeModalIcon = null)}
		onFileSelected={handleFileSelected}
		onReset={handleReset}
	/>
{/if}

<style>
	.settings-icons-container {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.btn-deactivate-banner {
		padding: 6px 12px;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
	}

	.btn-deactivate-banner:hover {
		background: var(--danger-soft);
		color: var(--danger-hover);
		border-color: var(--danger-border);
	}

	.theme-options-column {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.theme-option {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 14px;
		border-radius: 10px;
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		cursor: pointer;
		text-align: left;
		transition: all 0.15s ease;
	}

	.theme-option:hover {
		border-color: var(--border-strong);
		background: var(--bg-page);
	}

	.theme-option.active {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.radio-indicator {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 2px solid var(--border-strong);
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.radio-indicator.checked {
		border-color: var(--accent);
	}

	.radio-indicator.checked::after {
		content: '';
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--accent);
	}

	.theme-name {
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--text-heading);
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.community-pill {
		font-size: 0.68rem;
		padding: 2px 6px;
		border-radius: var(--radius-sm);
		background: var(--accent-soft);
		color: var(--accent-text);
		font-weight: 700;
	}

	.community-author {
		font-size: 0.75rem;
		color: var(--text-muted);
		font-weight: normal;
	}

	.fallback-section {
		margin-top: 14px;
		padding-top: 14px;
		border-top: 1px solid var(--border-subtle);
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
	}

	.fallback-title {
		font-size: 0.85rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.fallback-options {
		display: flex;
		gap: 6px;
	}

	.fallback-btn {
		padding: 4px 10px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		color: var(--text-secondary);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
	}

	.fallback-btn.active {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--text-on-accent);
	}

	.packs-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
</style>
