<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import AssetLibraryTabs from './AssetLibraryTabs.svelte';
	import AssetPackCard from './AssetPackCard.svelte';
	import { getAssetPackConfig } from '#lib/assets/registry.ts';
	import type {
		AssetPackKind,
		AssetPackLibraryResponse,
		AssetPackPayload,
		AssetPackSummary
	} from '#lib/assets/types.ts';
	import {
		createPack,
		deletePack,
		fetchPackLibrary,
		setPackActive,
		toggleDefaultPack,
		toggleLikePack,
		toggleSavePack,
		updatePack
	} from '#lib/client/api/assetPacksApi.ts';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant AssetPackLibrary
	 */
	interface Props {
		/** Type de pack géré par la bibliothèque */
		kind: AssetPackKind;
		/** Éditeur spécifique au type : reçoit le pack édité et les callbacks de sauvegarde/annulation */
		editor?: Snippet<
			[
				{
					editingPack: AssetPackSummary | null;
					onSave: (body: {
						id?: string;
						name: string;
						description?: string;
						payload: AssetPackPayload;
					}) => Promise<void>;
					onCancel: () => void;
				}
			]
		>;
		/** Callback appelé après toute modification de la bibliothèque (rafraîchissement des stores consommateurs) */
		onChange?: () => void;
		/** Callback appelé à chaque chargement de la bibliothèque (utile pour alimenter des widgets spécifiques) */
		onLibraryLoaded?: (library: AssetPackLibraryResponse) => void;
	}

	let { kind, editor, onChange, onLibraryLoaded }: Props = $props();

	const config = $derived(getAssetPackConfig(kind));

	let library = $state<AssetPackLibraryResponse | null>(null);
	let isLoading = $state(true);
	let errorMessage = $state('');
	let libraryTab = $state<'owned' | 'saved'>('owned');
	let editingPack = $state<AssetPackSummary | null>(null);

	/**
	 * Compte les éléments d'un pack via le registre.
	 */
	function countOf(pack: AssetPackSummary): number {
		return config.countItems(pack.payload as never);
	}

	/**
	 * Retourne les vignettes d'aperçu d'un pack via le registre.
	 */
	function previewsOf(pack: AssetPackSummary): string[] {
		return config.extractPreviews(pack.payload as never, 10);
	}

	/**
	 * Charge ou recharge la bibliothèque depuis l'API.
	 */
	async function load() {
		isLoading = true;
		try {
			library = await fetchPackLibrary(kind);
			onLibraryLoaded?.(library);
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : t('settings.assets.loadError');
		} finally {
			isLoading = false;
		}
	}

	/**
	 * Exécute une action serveur, recharge la bibliothèque et notifie le parent.
	 */
	async function run(action: () => Promise<unknown>) {
		errorMessage = '';
		try {
			await action();
			await load();
			onChange?.();
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : t('settings.assets.genericError');
		}
	}

	onMount(load);

	/**
	 * Crée ou met à jour un pack depuis l'éditeur.
	 */
	async function handleSave(body: {
		id?: string;
		name: string;
		description?: string;
		payload: AssetPackPayload;
	}) {
		const { id, ...rest } = body;
		if (id) {
			await updatePack(kind, id, rest as never);
		} else {
			await createPack(kind, rest as never);
		}
		editingPack = null;
		libraryTab = 'owned';
		await load();
		onChange?.();
	}

	/**
	 * Supprime un pack après confirmation.
	 */
	async function handleDelete(pack: AssetPackSummary) {
		if (!confirm(t('settings.assets.deleteConfirm', { name: pack.name }))) return;
		if (editingPack?.id === pack.id) editingPack = null;
		await run(() => deletePack(kind, pack.id));
	}

	const isActive = (id: string) => library?.activeIds.includes(id) ?? false;
	const isLiked = (id: string) => library?.likedIds.includes(id) ?? false;
	const isDefaultEnabled = (id: string) => !(library?.disabledDefaultIds.includes(id) ?? false);
</script>

<!--
  @component AssetPackLibrary
  @domain settings/assets
  @description Bibliothèque générique d'un type de pack (icônes, émojis, polices, filtres) pilotée par le registre et l'API unifiée.
  @responsibilities
    - Charger la bibliothèque (créations, sauvegardés, défauts d'instance) via l'API unifiée
    - Activer, désactiver, aimer, sauvegarder, publier et supprimer des packs
    - Gérer l'activation locale des packs par défaut de l'instance
    - Déléguer l'édition à un éditeur spécifique au type fourni via le snippet `editor`
-->

<div class="asset-library">
	{#if errorMessage}
		<p class="library-error" role="alert">{errorMessage}</p>
	{/if}

	{@render editor?.({
		editingPack,
		onSave: handleSave,
		onCancel: () => (editingPack = null)
	})}

	{#if library && library.instanceDefaults.length > 0}
		<SettingsCard title={t('settings.assets.instanceDefaultsTitle', { label: config.label })}>
			<p class="library-hint">
				{t('settings.assets.instanceDefaultsHint')}
			</p>
			<div class="library-list">
				{#each library.instanceDefaults as pack (pack.id)}
					<label class="default-row">
						<input
							type="checkbox"
							checked={isDefaultEnabled(pack.id)}
							onchange={() => run(() => toggleDefaultPack(kind, pack.id))}
						/>
						<strong>{pack.name}</strong>
						<span class="default-count">
							{countOf(pack)}
							{config.itemLabel}{countOf(pack) > 1 ? 's' : ''}
						</span>
					</label>
				{/each}
			</div>
		</SettingsCard>
	{/if}

	<SettingsCard title={t('settings.assets.libraryTitle', { label: config.label.toLowerCase() })}>
		{#if isLoading && !library}
			<p class="library-hint">{t('settings.assets.libraryLoading')}</p>
		{:else if library}
			<AssetLibraryTabs
				activeTab={libraryTab}
				ownedCount={library.owned.length}
				savedCount={library.saved.length}
				itemLabel={config.label}
				onTabChange={(tab) => (libraryTab = tab)}
			/>

			{#if libraryTab === 'owned'}
				{#if library.owned.length === 0}
					<p class="library-hint">{t('settings.assets.ownedEmpty')}</p>
				{:else}
					<div class="library-list">
						{#each library.owned as pack (pack.id)}
							<AssetPackCard
								id={pack.id}
								name={pack.name}
								description={pack.description}
								itemCount={countOf(pack)}
								itemLabel={config.itemLabel}
								previews={previewsOf(pack)}
								isActive={isActive(pack.id)}
								isEditing={editingPack?.id === pack.id}
								isPublished={pack.isPublished}
								isOwned={true}
								likesCount={pack.likesCount}
								isLiked={isLiked(pack.id)}
								onLike={() => run(() => toggleLikePack(kind, pack.id))}
								onActivate={() => run(() => setPackActive(kind, pack.id, true))}
								onDeactivate={() => run(() => setPackActive(kind, pack.id, false))}
								onEdit={editor ? () => (editingPack = pack) : undefined}
								onPublish={() => goto(resolve(`publier?packId=${pack.id}`))}
								onDelete={() => handleDelete(pack)}
							/>
						{/each}
					</div>
				{/if}
			{:else if library.saved.length === 0}
				<p class="library-hint">{t('settings.assets.savedEmpty')}</p>
			{:else}
				<div class="library-list">
					{#each library.saved as pack (pack.id)}
						<AssetPackCard
							id={pack.id}
							name={pack.name}
							description={pack.description}
							itemCount={countOf(pack)}
							itemLabel={config.itemLabel}
							previews={previewsOf(pack)}
							isActive={isActive(pack.id)}
							isOwned={false}
							likesCount={pack.likesCount}
							isLiked={isLiked(pack.id)}
							onLike={pack.isDeletedByOwner
								? undefined
								: () => run(() => toggleLikePack(kind, pack.id))}
							onActivate={() => run(() => setPackActive(kind, pack.id, true))}
							onDeactivate={() => run(() => setPackActive(kind, pack.id, false))}
							onRemoveSaved={() => run(() => toggleSavePack(kind, pack.id))}
						/>
					{/each}
				</div>
			{/if}
		{/if}
	</SettingsCard>
</div>

<style>
	.asset-library {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.library-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.library-hint {
		margin: 0 0 12px 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.library-error {
		margin: 0;
		font-size: 0.85rem;
		color: var(--danger-text);
	}

	.default-row {
		display: flex;
		align-items: center;
		gap: 10px;
		cursor: pointer;
	}

	.default-count {
		font-size: 0.75rem;
		color: var(--text-muted);
	}
</style>
