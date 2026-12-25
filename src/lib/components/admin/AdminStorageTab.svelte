<script lang="ts">
	/**
	 * @component AdminStorageTab
	 * @domain Admin / Storage
	 * @description Onglet de supervision du stockage serveur, plafond d'instance et nettoyage des médias orphelins.
	 * @responsibilities
	 * - Afficher la consommation de /app/data (uploads, sauvegardes, cache fédération réservé)
	 * - Présenter la jauge visuelle par rapport au quota d'instance ou au disque hôte
	 * - Permettre le réglage du plafond en mode self-hosted (lecture seule en mode hébergé)
	 * - Détecter les fichiers orphelins et permettre leur purge sécurisée
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { ServerAppStorageStats } from '#lib/types/index.ts';
	import { formatBytes } from '#lib/utils/format.ts';
	import { t } from '#lib/i18n/index.ts';

	export interface OrphanItem {
		filename: string;
		sizeBytes: number;
	}

	export interface OrphanMediaData {
		orphanCount: number;
		totalOrphanBytes: number;
		orphans: OrphanItem[];
	}

	interface StorageFormState {
		quotaSuccess?: boolean;
		quotaMessage?: string;
		quotaError?: string;
		message?: string;
	}

	interface Props {
		/** Métriques de stockage et quota d'instance */
		serverStorage: ServerAppStorageStats | null;
		/** Données et liste des fichiers médias orphelins */
		orphans: OrphanMediaData | null;
		/** Retour d'action formulaire (sauvegarde du quota ou purge) */
		form?: StorageFormState | null;
	}

	let { serverStorage, orphans, form = null }: Props = $props();

	const GB = 1024 * 1024 * 1024;

	let isCleaning = $state(false);
	let isSavingQuota = $state(false);

	let quotaGbInput = $derived(
		serverStorage?.quotaBytes != null
			? String(Math.round((serverStorage.quotaBytes / GB) * 10) / 10)
			: ''
	);

	let hasQuota = $derived(serverStorage !== null && serverStorage.quotaBytes !== null);

	let usedForProgressBytes = $derived.by(() => {
		if (!serverStorage) return 0;
		if (serverStorage.quotaBytes !== null) {
			return serverStorage.allocatedBytes;
		}
		if (serverStorage.totalDiskBytes > 0) {
			return Math.max(0, serverStorage.totalDiskBytes - serverStorage.freeDiskBytes);
		}
		return 0;
	});

	let totalForProgressBytes = $derived(serverStorage?.totalDiskBytes ?? 0);

	let diskPercent = $derived(
		totalForProgressBytes > 0
			? Math.min(100, Math.max(0, (usedForProgressBytes / totalForProgressBytes) * 100))
			: 0
	);

	let quotaSourceLabel = $derived.by(() => {
		switch (serverStorage?.quotaSource) {
			case 'managed':
				return t('admin.storage.sourceManaged');
			case 'managed_unconfigured':
				return t('admin.storage.sourceManagedUnconfigured');
			case 'env':
				return t('admin.storage.sourceEnv');
			case 'settings':
				return t('admin.storage.sourceSettings');
			default:
				return t('admin.storage.sourceUnlimited');
		}
	});
</script>

<section class="tab-section">
	<!-- DONNÉES DE L'APPLICATION (SERVEUR) -->
	<div class="server-storage-card">
		<div class="storage-card-header">
			<div>
				<h2>{t('admin.storage.cardTitle')}</h2>
				<p class="action-desc">
					{t('admin.storage.cardDesc')}
				</p>
			</div>
			<div class="header-badges">
				<span
					class={[
						'badge-source',
						{ 'badge-danger': serverStorage?.quotaSource === 'managed_unconfigured' }
					]}
				>
					{quotaSourceLabel}
				</span>
				{#if serverStorage?.uploadsCount}
					<span class="badge-count">
						{t('admin.storage.uploadsCount', { count: serverStorage.uploadsCount })}
					</span>
				{/if}
			</div>
		</div>

		{#if serverStorage?.quotaSource === 'managed_unconfigured'}
			<div class="orphan-alert alert-danger">
				<strong>{t('admin.storage.managedUnconfiguredTitle')}</strong>
				{t('admin.storage.managedUnconfiguredPart1')}<code>MANAGED_HOSTING=true</code>{t(
					'admin.storage.managedUnconfiguredPart2'
				)}
				<code>MANAGED_STORAGE_QUOTA_BYTES</code>
				{t('admin.storage.managedUnconfiguredPart3')}
			</div>
		{/if}

		<div class="storage-metrics-grid">
			<div class="metric-bubble">
				<span class="metric-label">{t('admin.storage.metricUploadsLabel')}</span>
				<strong class="metric-value primary">
					{formatBytes(serverStorage?.totalAppBytes ?? 0)}
				</strong>
				<span class="metric-sub">{t('admin.storage.metricUploadsSub')}</span>
			</div>

			{#if (serverStorage?.backupsBytes ?? 0) > 0}
				<div class="metric-bubble">
					<span class="metric-label">{t('admin.storage.metricBackupsLabel')}</span>
					<strong class="metric-value">
						{formatBytes(serverStorage?.backupsBytes ?? 0)}
					</strong>
					<span class="metric-sub">{t('admin.storage.metricBackupsSub')}</span>
				</div>
			{/if}

			{#if (serverStorage?.federationCacheReservedBytes ?? 0) > 0 || (serverStorage?.federationCacheBytes ?? 0) > 0}
				<div class="metric-bubble">
					<span class="metric-label">{t('admin.storage.metricFedCacheLabel')}</span>
					<strong class="metric-value">
						{formatBytes(
							Math.max(
								serverStorage?.federationCacheBytes ?? 0,
								serverStorage?.federationCacheReservedBytes ?? 0
							)
						)}
					</strong>
					<span class="metric-sub">
						{t('admin.storage.metricFedCacheUsed', {
							used: formatBytes(serverStorage?.federationCacheBytes ?? 0)
						})}
						{#if (serverStorage?.federationCacheReservedBytes ?? 0) > 0}
							{t('admin.storage.metricFedCacheReserved', {
								reserved: formatBytes(serverStorage?.federationCacheReservedBytes ?? 0)
							})}
							<a href={resolve('admin/federation')} class="inline-link">
								{t('admin.storage.adjustLink')}
							</a>)
						{/if}
					</span>
				</div>
			{/if}

			<div class="metric-bubble">
				<span class="metric-label">
					{#if hasQuota}
						{t('admin.storage.metricFreeQuotaLabel')}
					{:else}
						{t('admin.storage.metricFreeServerLabel')}
					{/if}
				</span>
				<strong class="metric-value success">
					{#if serverStorage?.quotaSource === 'managed_unconfigured'}
						{t('admin.storage.unavailable')}
					{:else}
						{formatBytes(serverStorage?.freeDiskBytes ?? 0)}
					{/if}
				</strong>
				<span class="metric-sub">
					{#if serverStorage?.quotaSource === 'managed_unconfigured'}
						{t('admin.storage.quotaNotProvided')}
					{:else if serverStorage && serverStorage.totalDiskBytes > 0}
						{hasQuota
							? t('admin.storage.ofTotalAllocated', {
									total: formatBytes(serverStorage.totalDiskBytes)
								})
							: t('admin.storage.ofTotalDisk', {
									total: formatBytes(serverStorage.totalDiskBytes)
								})}
					{:else}
						{t('admin.storage.freeDiskFallback')}
					{/if}
				</span>
			</div>
		</div>

		{#if serverStorage && totalForProgressBytes > 0}
			<div class="disk-progress-wrapper">
				<div class="disk-progress-labels">
					<span>
						{hasQuota ? t('admin.storage.progressQuota') : t('admin.storage.progressServer')}
					</span>
					<span>
						<strong>{formatBytes(usedForProgressBytes)}</strong> / {formatBytes(
							totalForProgressBytes
						)} ({diskPercent.toFixed(1)}%)
					</span>
				</div>
				<div class="progress-bar-bg">
					<div
						class="progress-bar-fill"
						style="width: {diskPercent}%; background-color: {diskPercent >= 95
							? '#ef4444'
							: diskPercent >= 80
								? '#f59e0b'
								: '#3b82f6'};"
					></div>
				</div>
				{#if hasQuota && diskPercent >= 95}
					<p class="quota-warning-text danger">
						{t('admin.storage.warningCritical')}
					</p>
				{:else if hasQuota && diskPercent >= 80}
					<p class="quota-warning-text warning">
						{t('admin.storage.warningHigh')}
					</p>
				{/if}
			</div>
		{/if}

		<!-- GESTION DU QUOTA D'INSTANCE -->
		{#if serverStorage?.isManagedHosting}
			<div class="quota-panel">
				<div class="quota-panel-info">
					<strong>{t('admin.storage.managedPanelTitle')}</strong>
					<p class="action-desc compact">
						{t('admin.storage.managedPanelDesc')}
					</p>
				</div>
				{#if serverStorage.vitrineUrl}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href="{serverStorage.vitrineUrl}/dashboard"
						target="_blank"
						rel="noopener noreferrer"
						class="btn btn-primary"
					>
						{t('admin.storage.manageSpaceBtn')}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</div>
		{:else if serverStorage?.canEditQuota}
			<div class="quota-panel">
				<div class="quota-panel-info">
					<strong>{t('admin.storage.selfHostedPanelTitle')}</strong>
					<p class="action-desc compact">
						{t('admin.storage.selfHostedPanelDesc')}
					</p>
				</div>

				<form
					method="POST"
					action="{resolve('admin/storage')}?/updateInstanceQuota"
					class="quota-form"
					{@attach enhance(() => {
						isSavingQuota = true;
						return async ({ update }) => {
							await update();
							isSavingQuota = false;
						};
					})}
				>
					<div class="quota-input-group">
						<input
							type="number"
							name="quotaGb"
							min="1"
							max="100000"
							step="1"
							placeholder={t('admin.storage.unlimitedPlaceholder')}
							bind:value={quotaGbInput}
							class="quota-input"
							aria-label={t('admin.storage.quotaInputAria')}
						/>
						<span class="quota-unit">{t('admin.storage.unitGb')}</span>
					</div>
					<button
						type="submit"
						name="mode"
						value="custom"
						class="btn btn-primary"
						disabled={isSavingQuota}
					>
						{isSavingQuota ? t('admin.storage.saving') : t('admin.storage.applyButton')}
					</button>
					{#if serverStorage.quotaSource === 'settings'}
						<button
							type="submit"
							name="mode"
							value="unlimited"
							class="btn btn-secondary"
							disabled={isSavingQuota}
						>
							{t('admin.storage.setUnlimitedButton')}
						</button>
					{/if}
				</form>
			</div>

			{#if form?.quotaError}
				<div class="orphan-alert alert-danger">{form.quotaError}</div>
			{:else if form?.quotaSuccess && form?.quotaMessage}
				<div class="orphan-alert alert-success">{form.quotaMessage}</div>
			{/if}
		{/if}
	</div>

	<div class="orphan-header-card">
		<div>
			<h2>{t('admin.storage.orphansTitle')}</h2>
			<p class="action-desc">
				{t('admin.storage.orphansDesc')}
			</p>
		</div>
		{#if orphans && orphans.orphanCount > 0}
			<form
				method="POST"
				action="{resolve('admin/storage')}?/cleanupOrphans"
				{@attach enhance(() => {
					isCleaning = true;
					return async ({ update }) => {
						await update();
						isCleaning = false;
					};
				})}
				onsubmit={(e) => {
					if (
						!confirm(
							t('admin.storage.orphansConfirm', {
								count: orphans.orphanCount,
								size: formatBytes(orphans.totalOrphanBytes)
							})
						)
					)
						e.preventDefault();
				}}
			>
				<button class="btn btn-red" disabled={isCleaning}>
					{isCleaning
						? t('admin.storage.cleaningOrphans')
						: t('admin.storage.cleanOrphansButton', { count: orphans.orphanCount })}
				</button>
			</form>
		{/if}
	</div>

	{#if orphans && orphans.orphanCount > 0}
		<div class="orphan-alert alert-warning">
			<strong>{orphans.orphanCount}</strong>
			{t('admin.storage.orphansAlertPrefix')}
			<strong>{formatBytes(orphans.totalOrphanBytes)}</strong>
			{t('admin.storage.orphansAlertSuffix')}
		</div>
		<div class="orphan-list">
			{#each orphans.orphans as orphan (orphan.filename)}
				<div class="orphan-item">
					<span class="orphan-filename">{orphan.filename}</span>
					<span class="orphan-filesize">{formatBytes(orphan.sizeBytes)}</span>
				</div>
			{/each}
		</div>
	{:else}
		<div class="orphan-alert alert-success">
			{t('admin.storage.orphansEmpty')}
		</div>
	{/if}
</section>

<style>
	.server-storage-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 20px;
		margin-bottom: 24px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.storage-card-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		flex-wrap: wrap;
		gap: 12px;
	}

	.storage-card-header h2 {
		margin: 0 0 6px 0;
		font-size: 1.25rem;
		color: var(--text-primary);
	}

	.header-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.action-desc {
		margin: 0 0 16px 0;
		font-size: 0.88rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.action-desc.compact {
		margin: 4px 0 0 0;
	}

	.storage-metrics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 14px;
	}

	.metric-bubble {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.metric-label {
		font-size: 0.85rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.metric-value {
		font-size: 1.45rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.metric-value.primary {
		color: var(--accent-text);
	}

	.metric-value.success {
		color: var(--success-text);
	}

	.metric-sub {
		font-size: 0.78rem;
		color: var(--text-faint);
	}

	.inline-link {
		color: var(--accent-text);
		text-decoration: underline;
	}

	.badge-count,
	.badge-source {
		background: var(--accent-soft);
		color: var(--accent-text);
		font-size: 0.8rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: var(--radius-lg);
	}

	.badge-source.badge-danger {
		background: var(--danger-soft);
		color: var(--danger-text);
	}

	.disk-progress-wrapper {
		display: flex;
		flex-direction: column;
		gap: 6px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 12px 16px;
	}

	.disk-progress-labels {
		display: flex;
		justify-content: space-between;
		font-size: 0.85rem;
		color: var(--text-secondary);
		flex-wrap: wrap;
		gap: 4px;
	}

	.progress-bar-bg {
		width: 100%;
		height: 10px;
		background: var(--bg-hover);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.progress-bar-fill {
		height: 100%;
		border-radius: var(--radius-sm);
		transition:
			width 0.3s ease,
			background-color 0.3s ease;
	}

	.quota-warning-text {
		margin: 4px 0 0 0;
		font-size: 0.82rem;
		font-weight: 500;
	}

	.quota-warning-text.warning {
		color: var(--warning-text);
	}

	.quota-warning-text.danger {
		color: var(--danger-text);
	}

	.quota-panel {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 14px;
		padding: 14px 16px;
		border-radius: var(--radius-md);
		background: var(--bg-page);
		border: 1px solid var(--border-default);
	}

	.quota-panel-info {
		flex: 1 1 280px;
	}

	.quota-form {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}

	.quota-input-group {
		display: inline-flex;
		align-items: center;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		background: var(--bg-surface);
		overflow: hidden;
	}

	.quota-input {
		width: 100px;
		padding: 7px 10px;
		border: none;
		background: transparent;
		color: var(--text-primary);
		font-size: 0.9rem;
	}

	.quota-unit {
		padding: 0 10px 0 4px;
		font-size: 0.85rem;
		color: var(--text-muted);
		font-weight: 600;
	}

	.orphan-header-card {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 16px;
		margin-bottom: 16px;
	}

	.orphan-header-card h2 {
		margin: 0 0 6px 0;
		font-size: 1.25rem;
		color: var(--text-primary);
	}

	.orphan-alert {
		padding: 12px 16px;
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		margin-bottom: 16px;
	}

	.alert-warning {
		background: var(--warning-soft);
		color: var(--warning-text);
		border: 1px solid var(--warning-border);
	}

	.alert-danger {
		background: var(--danger-soft);
		color: var(--danger-text);
		border: 1px solid var(--danger-border);
	}

	.alert-success {
		background: var(--success-soft);
		color: var(--success-text);
		border: 1px solid var(--success-border);
	}

	.orphan-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 280px;
		overflow-y: auto;
		background: var(--bg-page);
		padding: 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
	}

	.orphan-item {
		display: flex;
		justify-content: space-between;
		padding: 8px 12px;
		background: var(--bg-surface);
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		border: 1px solid #f3f4f6;
		font-family: monospace;
	}

	.orphan-filename {
		color: var(--text-secondary);
		word-break: break-all;
	}

	.orphan-filesize {
		color: var(--danger-hover);
		font-weight: 600;
		margin-left: 12px;
		white-space: nowrap;
	}

	.btn {
		padding: 8px 14px;
		border: none;
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		color: var(--text-on-accent);
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		transition: opacity 0.15s ease;
	}

	.btn:hover {
		opacity: 0.9;
	}

	.btn-red {
		background: var(--danger-hover);
	}
</style>
