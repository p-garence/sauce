<!--
  @component AdminAssetPacksManager
  @domain Admin / Appearance
  @description Gestionnaire admin générique pour un type d'Asset Pack (défauts d'instance et ajout unique aux utilisateurs existants).
  @responsibilities
    - Charger la liste des packs locaux d'un type donné via `/api/admin/asset-packs/[kind]`
    - Filtrer les packs par nom ou auteur
    - Définir ou retirer les packs par défaut de l'instance (respecte le mode single ou multi)
    - Pousser un pack une seule fois dans la bibliothèque des utilisateurs locaux existants
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { getAssetPackConfig } from '#lib/assets/registry.ts';
	import type { AssetPackKind, AssetPackSummary } from '#lib/assets/types.ts';
	import {
		adminFetchPacks,
		adminPushPack,
		adminSetDefaults
	} from '#lib/client/api/assetPacksApi.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Type de pack géré (icon, emoji, etc.) */
		kind: AssetPackKind;
		/** Titre optionnel de la section */
		title?: string;
		/** Sous-titre optionnel de la section */
		subtitle?: string;
	}

	let { kind, title, subtitle }: Props = $props();

	const config = $derived(getAssetPackConfig(kind));

	let packs = $state<AssetPackSummary[]>([]);
	let isLoading = $state(true);
	let search = $state('');
	let busyPackId = $state<string | null>(null);
	let pushingPackId = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	const filteredPacks = $derived(
		packs.filter((p) => {
			const q = search.trim().toLowerCase();
			if (!q) return true;
			const nameMatch = p.name.toLowerCase().includes(q);
			const ownerMatch = p.owner?.username?.toLowerCase().includes(q) ?? false;
			return nameMatch || ownerMatch;
		})
	);

	function countOf(pack: AssetPackSummary): number {
		return config.countItems(pack.payload as never);
	}

	function previewsOf(pack: AssetPackSummary): string[] {
		return config.extractPreviews(pack.payload as never, 8);
	}

	async function loadPacks() {
		isLoading = true;
		errorMessage = null;
		try {
			const res = await adminFetchPacks(kind);
			packs = res.packs;
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : t('admin.appearance.packsLoadError');
		} finally {
			isLoading = false;
		}
	}

	onMount(loadPacks);

	async function handleToggleDefault(pack: AssetPackSummary) {
		busyPackId = pack.id;
		statusMessage = null;
		errorMessage = null;
		try {
			const currentDefaultIds = packs.filter((p) => p.isInstanceDefault).map((p) => p.id);
			let nextDefaultIds: string[];

			if (pack.isInstanceDefault) {
				nextDefaultIds = currentDefaultIds.filter((id) => id !== pack.id);
			} else if (config.activationMode === 'single') {
				nextDefaultIds = [pack.id];
			} else {
				nextDefaultIds = [...currentDefaultIds, pack.id];
			}

			await adminSetDefaults(kind, nextDefaultIds);
			const nextSet = new Set(nextDefaultIds);
			packs = packs.map((p) => ({
				...p,
				isInstanceDefault: nextSet.has(p.id),
				isPublished: nextSet.has(p.id) ? true : p.isPublished
			}));
			statusMessage = nextSet.has(pack.id)
				? t('admin.appearance.packsSetDefaultSuccess', { name: pack.name })
				: t('admin.appearance.packsRemoveDefaultSuccess', { name: pack.name });
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : t('admin.appearance.packsUpdateError');
		} finally {
			busyPackId = null;
		}
	}

	async function handlePushToExistingUsers(pack: AssetPackSummary) {
		const modeHint =
			config.activationMode === 'single'
				? t('admin.appearance.packsPushHintSingle')
				: t('admin.appearance.packsPushHintMulti');
		if (!confirm(t('admin.appearance.packsPushConfirm', { name: pack.name, hint: modeHint }))) {
			return;
		}

		pushingPackId = pack.id;
		statusMessage = null;
		errorMessage = null;
		try {
			const res = await adminPushPack(kind, pack.id);
			statusMessage =
				res.pushedCount > 0
					? t('admin.appearance.packsPushSuccess', { name: pack.name, count: res.pushedCount })
					: t('admin.appearance.packsPushNone', { name: pack.name });
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : t('admin.appearance.packsPushError');
		} finally {
			pushingPackId = null;
		}
	}
</script>

<section class="card-section">
	<div class="section-header">
		<div>
			<h2 class="section-title">
				{title || t('admin.appearance.packsDefaultTitle', { label: config.label })}
			</h2>
			<p class="section-subtitle">
				{#if subtitle}
					{subtitle}
				{:else if config.activationMode === 'single'}
					{t('admin.appearance.packsSubtitleSingle')}
				{:else}
					{t('admin.appearance.packsSubtitleMulti')}
				{/if}
			</p>
		</div>
	</div>

	{#if statusMessage}
		<p class="status-banner success" role="status">{statusMessage}</p>
	{/if}
	{#if errorMessage}
		<p class="status-banner error" role="alert">{errorMessage}</p>
	{/if}

	<div class="search-bar-row">
		<input
			type="text"
			class="search-input"
			placeholder={t('admin.appearance.packsSearchPlaceholder')}
			bind:value={search}
		/>
	</div>

	{#if isLoading}
		<div class="empty-state">
			<p>{t('admin.appearance.packsLoading')}</p>
		</div>
	{:else if filteredPacks.length === 0}
		<div class="empty-state">
			<p>{t('admin.appearance.packsEmpty')}</p>
		</div>
	{:else}
		<div class="packs-grid">
			{#each filteredPacks as pack (pack.id)}
				{const count = $derived(countOf(pack))}
				{const previews = $derived(previewsOf(pack))}
				<div class={['pack-card', { 'is-default': pack.isInstanceDefault }]}>
					<div class="pack-card-header">
						<div>
							<h4 class="pack-name">{pack.name}</h4>
							<span class="pack-meta">
								{t('admin.appearance.packsByAuthor', {
									author: pack.owner?.username
										? formatUserHandle(pack.owner.username, page.url.host)
										: t('admin.appearance.anonymous')
								})}
							</span>
						</div>
						<div class="pack-badges">
							{#if pack.isInstanceDefault}
								<span class="badge-default">{t('admin.appearance.badgeDefault')}</span>
							{/if}
							{#if pack.isPublished}
								<span class="badge-published">{t('admin.appearance.badgePublished')}</span>
							{/if}
						</div>
					</div>

					{#if pack.description}
						<p class="pack-desc">{pack.description}</p>
					{/if}

					{#if previews.length > 0}
						<div class="preview-row">
							{#each previews as src, i (`${pack.id}-${i}`)}
								<img {src} alt="" class="preview-thumb" loading="lazy" />
							{/each}
							{#if count > previews.length}
								<span class="more-items">+{count - previews.length}</span>
							{/if}
						</div>
					{/if}

					<div class="pack-stats">
						<span>{count} {config.itemLabel}{count > 1 ? 's' : ''}</span>
						<span>{t('admin.appearance.likesStat', { count: pack.likesCount })}</span>
					</div>

					<div class="pack-actions">
						<button
							type="button"
							class={['btn-action', { 'btn-active': pack.isInstanceDefault }]}
							disabled={busyPackId === pack.id}
							onclick={() => handleToggleDefault(pack)}
						>
							{#if busyPackId === pack.id}
								{t('admin.appearance.busy')}
							{:else if pack.isInstanceDefault}
								{t('admin.appearance.removeDefaultBtn')}
							{:else}
								{t('admin.appearance.setDefaultBtn')}
							{/if}
						</button>

						<button
							type="button"
							class="btn-action btn-secondary"
							disabled={pushingPackId === pack.id}
							onclick={() => handlePushToExistingUsers(pack)}
						>
							{pushingPackId === pack.id
								? t('admin.appearance.pushing')
								: t('admin.appearance.pushToMembersBtn')}
						</button>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.card-section {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.section-title {
		margin: 0 0 6px 0;
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.section-subtitle {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.status-banner {
		margin: 0;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
	}

	.status-banner.success {
		background: var(--bg-surface-hover);
		border: 1px solid var(--border-strong);
		color: var(--text-primary);
	}

	.status-banner.error {
		background: var(--danger-bg, rgba(220, 38, 38, 0.08));
		border: 1px solid var(--danger-border, rgba(220, 38, 38, 0.3));
		color: var(--danger-text);
	}

	.search-input {
		width: 100%;
		box-sizing: border-box;
		padding: 9px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-input, var(--bg-base));
		color: var(--text-primary);
		font-size: 0.9rem;
	}

	.empty-state p {
		margin: 0;
	}

	.packs-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 14px;
	}

	.pack-card {
		background: var(--bg-base);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.pack-card.is-default {
		border-color: var(--accent);
	}

	.pack-card-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 8px;
	}

	.pack-name {
		margin: 0;
		font-size: 0.96rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.pack-meta {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.pack-badges {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}

	.badge-default,
	.badge-published {
		font-size: 0.72rem;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-full);
	}

	.badge-default {
		background: var(--accent);
		color: var(--text-on-accent);
	}

	.badge-published {
		background: var(--bg-surface-hover);
		color: var(--text-secondary);
		border: 1px solid var(--border-default);
	}

	.pack-desc {
		margin: 0;
		font-size: 0.84rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.preview-row {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}

	.preview-thumb {
		width: 24px;
		height: 24px;
		object-fit: contain;
	}

	.more-items {
		font-size: 0.75rem;
		color: var(--text-muted);
		font-weight: 600;
	}

	.pack-stats {
		display: flex;
		justify-content: space-between;
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.pack-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: auto;
	}

	.btn-action {
		padding: 6px 11px;
		border-radius: var(--radius-sm);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid var(--accent);
		background: var(--accent);
		color: var(--text-on-accent);
	}

	.btn-action.btn-active,
	.btn-action.btn-secondary {
		background: var(--bg-surface);
		color: var(--text-primary);
		border-color: var(--border-strong);
	}

	.btn-action:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
