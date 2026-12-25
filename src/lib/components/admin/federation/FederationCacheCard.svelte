<!--
  @component FederationCacheCard
  @domain admin
  @description Carte de configuration des stratégies de cache (RAM vs BDD), TTLs, timeout et quota disque dédié aux médias fédérés.
  @responsibilities
  - Permettre d'ajuster la stratégie de cache et les délais pour les tests de performance.
  - Afficher l'occupation du quota disque du cache médias inter-instances.
  - Proposer la synchronisation manuelle des annuaires et la purge des caches.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { t } from '#lib/i18n/index.ts';
	import { formatBytes } from '#lib/utils/format.ts';
	import type { InstanceFederationSettings } from '#lib/types/index.ts';
	import type { FederationMediaCacheStats } from '#lib/types/index.ts';

	interface Props {
		cacheConfig: InstanceFederationSettings;
		mediaCacheStats: FederationMediaCacheStats;
		federationActive: boolean;
	}

	let { cacheConfig, mediaCacheStats, federationActive }: Props = $props();

	let saving = $state(false);
	let busyAction = $state<string | null>(null);

	let mediaQuotaMb = $derived(Math.round(cacheConfig.mediaCacheMaxBytes / (1024 * 1024)));
</script>

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>{t('admin.federation.cache.title')}</h2>
			<p class="subtitle">
				{t('admin.federation.cache.subtitle')}
			</p>
		</div>
		<span class="strategy-pill">
			{cacheConfig.feedCacheStrategy === 'db'
				? t('admin.federation.cache.pillDb')
				: t('admin.federation.cache.pillMemory')}
		</span>
	</div>

	<!-- Jauge quota disque médias fédérés -->
	<div class="quota-box">
		<div class="quota-head">
			<strong>{t('admin.federation.cache.quotaTitle')}</strong>
			<span class="quota-numbers">
				{#if mediaCacheStats.maxBytes === 0}
					{t('admin.federation.cache.quotaDisabled')}
				{:else}
					{formatBytes(mediaCacheStats.totalBytes)} / {formatBytes(mediaCacheStats.maxBytes)}
					({t('admin.federation.cache.fileCount', { count: mediaCacheStats.fileCount })})
				{/if}
			</span>
		</div>
		{#if mediaCacheStats.maxBytes > 0}
			<div class="quota-bar">
				<div
					class={['quota-fill', { high: mediaCacheStats.usagePercent >= 85 }]}
					style="width: {mediaCacheStats.usagePercent}%"
				></div>
			</div>
		{/if}
	</div>

	<form
		method="POST"
		action="?/updateCacheSettings"
		class="cache-form"
		{@attach enhance(() => {
			saving = true;
			return async ({ update }) => {
				await update({ reset: false });
				saving = false;
			};
		})}
	>
		<div class="form-grid">
			<label class="field">
				<span>{t('admin.federation.cache.strategyLabel')}</span>
				<select name="feedCacheStrategy" value={cacheConfig.feedCacheStrategy}>
					<option value="memory">{t('admin.federation.cache.strategyMemory')}</option>
					<option value="db">{t('admin.federation.cache.strategyDb')}</option>
				</select>
			</label>

			<label class="field">
				<span>{t('admin.federation.cache.feedTtlLabel')}</span>
				<input
					type="number"
					name="feedCacheTtlSeconds"
					min="10"
					max="86400"
					step="10"
					value={cacheConfig.feedCacheTtlSeconds}
					required
				/>
			</label>

			<label class="field">
				<span>{t('admin.federation.cache.dirSyncLabel')}</span>
				<input
					type="number"
					name="directorySyncIntervalMinutes"
					min="1"
					max="1440"
					value={cacheConfig.directorySyncIntervalMinutes}
					required
				/>
			</label>

			<label class="field">
				<span>{t('admin.federation.cache.timeoutLabel')}</span>
				<input
					type="number"
					name="remoteFetchTimeoutMs"
					min="500"
					max="30000"
					step="100"
					value={cacheConfig.remoteFetchTimeoutMs}
					required
				/>
			</label>

			<label class="field">
				<span>{t('admin.federation.cache.mediaQuotaLabel')}</span>
				<input
					type="number"
					name="mediaCacheMaxMb"
					min="0"
					max="51200"
					step="64"
					value={mediaQuotaMb}
					required
				/>
			</label>

			<label class="field">
				<span>{t('admin.federation.cache.mediaTtlLabel')}</span>
				<input
					type="number"
					name="mediaCacheTtlHours"
					min="1"
					max="720"
					value={cacheConfig.mediaCacheTtlHours}
					required
				/>
			</label>
		</div>

		<div class="form-footer">
			<button type="submit" class="btn-primary" disabled={saving || busyAction !== null}>
				{saving ? t('admin.federation.cache.saving') : t('admin.federation.cache.saveButton')}
			</button>
		</div>
	</form>

	<div class="maintenance-row">
		<form
			method="POST"
			action="?/syncDirectories"
			{@attach enhance(() => {
				busyAction = 'sync';
				return async ({ update }) => {
					await update();
					busyAction = null;
				};
			})}
		>
			<button
				type="submit"
				class="btn-secondary"
				disabled={!federationActive || saving || busyAction !== null}
			>
				{busyAction === 'sync'
					? t('admin.federation.cache.syncing')
					: t('admin.federation.cache.syncButton')}
			</button>
		</form>

		<form
			method="POST"
			action="?/purgeCaches"
			{@attach enhance(() => {
				busyAction = 'purge';
				return async ({ update }) => {
					await update();
					busyAction = null;
				};
			})}
		>
			<button type="submit" class="btn-danger-outline" disabled={saving || busyAction !== null}>
				{busyAction === 'purge'
					? t('admin.federation.cache.purging')
					: t('admin.federation.cache.purgeButton')}
			</button>
		</form>
	</div>
</section>

<style>
	.strategy-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: var(--radius-full);
		background: var(--info-soft);
		color: var(--accent-text);
		white-space: nowrap;
	}

	.quota-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.quota-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		font-size: 0.88rem;
		color: var(--text-primary);
	}

	.quota-numbers {
		font-size: 0.84rem;
		color: var(--text-secondary);
		font-weight: 500;
	}

	.quota-bar {
		height: 8px;
		background: var(--bg-hover);
		border-radius: var(--radius-full);
		overflow: hidden;
	}

	.quota-fill {
		height: 100%;
		background: var(--accent);
		border-radius: var(--radius-full);
		transition: width 0.25s ease;
	}

	.quota-fill.high {
		background: var(--danger-hover);
	}

	.cache-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.form-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.field span {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.field input,
	.field select {
		padding: 9px 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.form-footer {
		display: flex;
		justify-content: flex-start;
	}

	.maintenance-row {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		padding-top: 12px;
		border-top: 1px solid var(--border-subtle);
	}

	.btn-danger-outline {
		border: 1px solid var(--danger-border);
		border-radius: var(--radius-md);
		padding: 8px 14px;
		background: var(--bg-surface);
		color: var(--danger-hover);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-danger-outline:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
