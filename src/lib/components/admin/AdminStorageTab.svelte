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
				return 'Quota géré par votre hébergeur';
			case 'managed_unconfigured':
				return 'Quota hébergeur non configuré';
			case 'env':
				return 'Verrouillé par variable serveur';
			case 'settings':
				return 'Plafond manuel actif';
			default:
				return 'Illimité (tout le disque serveur)';
		}
	});
</script>

<section class="tab-section">
	<!-- DONNÉES DE L'APPLICATION (SERVEUR) -->
	<div class="server-storage-card">
		<div class="storage-card-header">
			<div>
				<h2>Stockage de l'instance (/app/data)</h2>
				<p class="action-desc">
					Consommation des fichiers hébergés par cette instance (médias, sauvegardes locales et
					réserve de cache fédération).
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
					<span class="badge-count">{serverStorage.uploadsCount} fichier(s) média</span>
				{/if}
			</div>
		</div>

		{#if serverStorage?.quotaSource === 'managed_unconfigured'}
			<div class="orphan-alert alert-danger">
				<strong>Configuration du quota manquante :</strong> cette instance fonctionne en mode
				hébergé (<code>MANAGED_HOSTING=true</code>), mais la variable
				<code>MANAGED_STORAGE_QUOTA_BYTES</code> n'est pas définie. Re-synchronisez le stockage depuis
				la console d'administration de la vitrine.
			</div>
		{/if}

		<div class="storage-metrics-grid">
			<div class="metric-bubble">
				<span class="metric-label">Médias hébergés (uploads)</span>
				<strong class="metric-value primary">
					{formatBytes(serverStorage?.totalAppBytes ?? 0)}
				</strong>
				<span class="metric-sub">Photos, vidéos, stories, chats et packs</span>
			</div>

			{#if (serverStorage?.backupsBytes ?? 0) > 0}
				<div class="metric-bubble">
					<span class="metric-label">Sauvegardes locales</span>
					<strong class="metric-value">
						{formatBytes(serverStorage?.backupsBytes ?? 0)}
					</strong>
					<span class="metric-sub">Archives présentes dans backups/</span>
				</div>
			{/if}

			{#if (serverStorage?.federationCacheReservedBytes ?? 0) > 0 || (serverStorage?.federationCacheBytes ?? 0) > 0}
				<div class="metric-bubble">
					<span class="metric-label">Cache fédération</span>
					<strong class="metric-value">
						{formatBytes(
							Math.max(
								serverStorage?.federationCacheBytes ?? 0,
								serverStorage?.federationCacheReservedBytes ?? 0
							)
						)}
					</strong>
					<span class="metric-sub">
						{formatBytes(serverStorage?.federationCacheBytes ?? 0)} utilisés
						{#if (serverStorage?.federationCacheReservedBytes ?? 0) > 0}
							({formatBytes(serverStorage?.federationCacheReservedBytes ?? 0)} réservés —

							<a href={resolve('admin/federation')} class="inline-link">ajuster</a>)
						{/if}
					</span>
				</div>
			{/if}

			<div class="metric-bubble">
				<span class="metric-label">
					{#if hasQuota}
						Espace disponible sur le quota
					{:else}
						Espace restant sur le serveur
					{/if}
				</span>
				<strong class="metric-value success">
					{#if serverStorage?.quotaSource === 'managed_unconfigured'}
						Indisponible
					{:else}
						{formatBytes(serverStorage?.freeDiskBytes ?? 0)}
					{/if}
				</strong>
				<span class="metric-sub">
					{#if serverStorage?.quotaSource === 'managed_unconfigured'}
						Quota non transmis par le provisioner
					{:else if serverStorage && serverStorage.totalDiskBytes > 0}
						sur {formatBytes(serverStorage.totalDiskBytes)}
						{hasQuota ? 'alloués à l’instance' : 'au total'}
					{:else}
						Espace disque libre
					{/if}
				</span>
			</div>
		</div>

		{#if serverStorage && totalForProgressBytes > 0}
			<div class="disk-progress-wrapper">
				<div class="disk-progress-labels">
					<span>
						{hasQuota ? "Occupation du quota de l'instance" : 'Occupation du disque serveur'}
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
						Espace presque saturé : les nouveaux uploads seront bloqués dès 100 %.
					</p>
				{:else if hasQuota && diskPercent >= 80}
					<p class="quota-warning-text warning">
						Plus de 80 % de l'espace alloué est engagé. Pensez à nettoyer les orphelins ou à
						augmenter le quota.
					</p>
				{/if}
			</div>
		{/if}

		<!-- GESTION DU QUOTA D'INSTANCE -->
		{#if serverStorage?.isManagedHosting}
			<div class="quota-panel">
				<div class="quota-panel-info">
					<strong>Plafond d'espace hébergé</strong>
					<p class="action-desc compact">
						En mode hébergé, la capacité disque est définie depuis votre espace client. Les
						administrateurs de l'instance ne peuvent pas modifier ce plafond localement.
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
						Gérer mon espace
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</div>
		{:else if serverStorage?.canEditQuota}
			<div class="quota-panel">
				<div class="quota-panel-info">
					<strong>Plafond d'espace disque (auto-hébergement)</strong>
					<p class="action-desc compact">
						Par défaut, l'instance utilise tout l'espace disque disponible sur votre serveur. Vous
						pouvez fixer une limite manuelle en Go (le cache média fédéré est réservé dans cette
						enveloppe).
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
							placeholder="Illimité"
							bind:value={quotaGbInput}
							class="quota-input"
							aria-label="Plafond de stockage en Go"
						/>
						<span class="quota-unit">Go</span>
					</div>
					<button
						type="submit"
						name="mode"
						value="custom"
						class="btn btn-primary"
						disabled={isSavingQuota}
					>
						{isSavingQuota ? 'Enregistrement...' : 'Appliquer'}
					</button>
					{#if serverStorage.quotaSource === 'settings'}
						<button
							type="submit"
							name="mode"
							value="unlimited"
							class="btn btn-secondary"
							disabled={isSavingQuota}
						>
							Passer en illimité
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
			<h2>Détection et Nettoyage des Médias Orphelins</h2>
			<p class="action-desc">
				Fichiers présents sur le disque (`uploads/`) non rattachés aux publications, stories,
				messages de chat ou profils. Une période de sécurité de 2h protège les envois et brouillons
				en cours.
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
							`Supprimer définitivement les ${orphans.orphanCount} fichiers orphelins (${formatBytes(orphans.totalOrphanBytes)}) ?`
						)
					)
						e.preventDefault();
				}}
			>
				<button class="btn btn-red" disabled={isCleaning}>
					{isCleaning
						? 'Nettoyage en cours...'
						: `Nettoyer tous les orphelins (${orphans.orphanCount})`}
				</button>
			</form>
		{/if}
	</div>

	{#if orphans && orphans.orphanCount > 0}
		<div class="orphan-alert alert-warning">
			<strong>{orphans.orphanCount}</strong> fichier(s) orphelin(s) détecté(s), occupant
			<strong>{formatBytes(orphans.totalOrphanBytes)}</strong> d'espace disque inutile.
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
			Aucun fichier orphelin détecté. Le stockage est parfaitement propre.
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
