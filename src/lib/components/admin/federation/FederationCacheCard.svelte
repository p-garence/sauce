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
	import type { InstanceFederationSettings } from '$lib/types';
	import type { FederationMediaCacheStats } from '$lib/server/federation/types';

	interface Props {
		cacheConfig: InstanceFederationSettings;
		mediaCacheStats: FederationMediaCacheStats;
		federationActive: boolean;
	}

	let { cacheConfig, mediaCacheStats, federationActive }: Props = $props();

	let saving = $state(false);
	let busyAction = $state<string | null>(null);

	let mediaQuotaMb = $derived(Math.round(cacheConfig.mediaCacheMaxBytes / (1024 * 1024)));

	function formatBytes(bytes: number): string {
		if (bytes <= 0) return '0 Mo';
		const mb = bytes / (1024 * 1024);
		if (mb >= 1024) return `${(mb / 1024).toFixed(2)} Go`;
		return `${mb.toFixed(1)} Mo`;
	}
</script>

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>Stratégie de cache, performances & quota médias</h2>
			<p class="subtitle">
				Ajustez à chaud le mode de cache (RAM vs PostgreSQL), les TTLs et l'espace disque réservé
				aux médias distants.
			</p>
		</div>
		<span class="strategy-pill">
			{cacheConfig.feedCacheStrategy === 'db' ? 'Cache BDD (PostgreSQL)' : 'Cache Mémoire (RAM)'}
		</span>
	</div>

	<!-- Jauge quota disque médias fédérés -->
	<div class="quota-box">
		<div class="quota-head">
			<strong>Cache disque médias inter-instances</strong>
			<span class="quota-numbers">
				{#if mediaCacheStats.maxBytes === 0}
					Désactivé (proxy streaming pur)
				{:else}
					{formatBytes(mediaCacheStats.totalBytes)} / {formatBytes(mediaCacheStats.maxBytes)}
					({mediaCacheStats.fileCount} fichier{mediaCacheStats.fileCount > 1 ? 's' : ''})
				{/if}
			</span>
		</div>
		{#if mediaCacheStats.maxBytes > 0}
			<div class="quota-bar">
				<div
					class="quota-fill"
					class:high={mediaCacheStats.usagePercent >= 85}
					style="width: {mediaCacheStats.usagePercent}%"
				></div>
			</div>
		{/if}
	</div>

	<form
		method="POST"
		action="?/updateCacheSettings"
		class="cache-form"
		use:enhance={() => {
			saving = true;
			return async ({ update }) => {
				await update({ reset: false });
				saving = false;
			};
		}}
	>
		<div class="form-grid">
			<label class="field">
				<span>Stratégie cache du flux « Instances amies »</span>
				<select name="feedCacheStrategy" value={cacheConfig.feedCacheStrategy}>
					<option value="memory">Mémoire RAM (rapide, volatile)</option>
					<option value="db">Base de données PostgreSQL (persistant)</option>
				</select>
			</label>

			<label class="field">
				<span>TTL du cache flux (secondes)</span>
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
				<span>Synchro annuaire profils (minutes)</span>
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
				<span>Timeout requête distante (ms)</span>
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
				<span>Quota disque cache médias (Mo · 0 = désactivé)</span>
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
				<span>Rétention cache médias (heures)</span>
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
				{saving ? 'Enregistrement…' : 'Enregistrer les réglages de cache'}
			</button>
		</div>
	</form>

	<div class="maintenance-row">
		<form
			method="POST"
			action="?/syncDirectories"
			use:enhance={() => {
				busyAction = 'sync';
				return async ({ update }) => {
					await update();
					busyAction = null;
				};
			}}
		>
			<button
				type="submit"
				class="btn-secondary"
				disabled={!federationActive || saving || busyAction !== null}
			>
				{busyAction === 'sync' ? 'Synchronisation…' : 'Synchroniser les annuaires maintenant'}
			</button>
		</form>

		<form
			method="POST"
			action="?/purgeCaches"
			use:enhance={() => {
				busyAction = 'purge';
				return async ({ update }) => {
					await update();
					busyAction = null;
				};
			}}
		>
			<button type="submit" class="btn-danger-outline" disabled={saving || busyAction !== null}>
				{busyAction === 'purge' ? 'Purge…' : 'Vider les caches (flux + médias)'}
			</button>
		</form>
	</div>
</section>

<style>
	.fed-card {
		background: #ffffff;
		border: 1px solid #e5e7eb;
		border-radius: 12px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.card-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}

	.card-header h2 {
		margin: 0;
		font-size: 1.1rem;
		color: #111827;
	}

	.subtitle {
		margin: 4px 0 0;
		font-size: 0.88rem;
		color: #6b7280;
	}

	.strategy-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: 999px;
		background: #eff6ff;
		color: #1d4ed8;
		white-space: nowrap;
	}

	.quota-box {
		background: #f9fafb;
		border: 1px solid #e5e7eb;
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
		color: #111827;
	}

	.quota-numbers {
		font-size: 0.84rem;
		color: #4b5563;
		font-weight: 500;
	}

	.quota-bar {
		height: 8px;
		background: #e5e7eb;
		border-radius: 999px;
		overflow: hidden;
	}

	.quota-fill {
		height: 100%;
		background: #2563eb;
		border-radius: 999px;
		transition: width 0.25s ease;
	}

	.quota-fill.high {
		background: #dc2626;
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
		color: #374151;
	}

	.field input,
	.field select {
		padding: 9px 10px;
		border: 1px solid #d1d5db;
		border-radius: 8px;
		font-size: 0.9rem;
		background: #ffffff;
		color: #111827;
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
		border-top: 1px solid #f1f5f9;
	}

	.btn-primary {
		border: none;
		border-radius: 8px;
		padding: 9px 16px;
		background: #111827;
		color: #ffffff;
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-secondary {
		border: 1px solid #d1d5db;
		border-radius: 8px;
		padding: 8px 14px;
		background: #ffffff;
		color: #111827;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-danger-outline {
		border: 1px solid #fca5a5;
		border-radius: 8px;
		padding: 8px 14px;
		background: #ffffff;
		color: #dc2626;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
