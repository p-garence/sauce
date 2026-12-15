<!--
  @component FederationOutboxCard
  @domain admin
  @description Carte d'administration affichant l'état de la file d'envoi fédérée (Outbox) et les derniers échecs.
  @responsibilities
  - Afficher les compteurs en attente, envoyés et en échec de `federation_outbox`.
  - Lister les derniers événements en échec avec le message d'erreur et permettre leur relance.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { FederationOutboxStats } from '$lib/types';

	interface Props {
		outboxStats: FederationOutboxStats;
		federationActive: boolean;
	}

	let { outboxStats, federationActive }: Props = $props();
	let isRetrying = $state(false);
</script>

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>File d'envoi inter-instances (Outbox)</h2>
			<p class="subtitle">
				Suivi des événements signés envoyés aux autres serveurs (abonnements, publications,
				interactions, messages).
			</p>
		</div>
		{#if outboxStats.failed > 0}
			<form
				method="POST"
				action="?/retryOutbox"
				use:enhance={() => {
					isRetrying = true;
					return async ({ update }) => {
						await update();
						isRetrying = false;
					};
				}}
			>
				<button type="submit" class="btn-retry" disabled={isRetrying || !federationActive}>
					{isRetrying ? 'Relance...' : `Relancer les échecs (${outboxStats.failed})`}
				</button>
			</form>
		{/if}
	</div>

	<div class="stats-grid">
		<div class="stat-box">
			<span class="stat-label">En attente</span>
			<strong class="stat-value">{outboxStats.pending + outboxStats.processing}</strong>
		</div>
		<div class="stat-box ok">
			<span class="stat-label">Envoyés</span>
			<strong class="stat-value">{outboxStats.sent}</strong>
		</div>
		<div class="stat-box" class:err={outboxStats.failed > 0}>
			<span class="stat-label">En échec</span>
			<strong class="stat-value">{outboxStats.failed}</strong>
		</div>
	</div>

	{#if outboxStats.recentFailures.length > 0}
		<div class="failures-list">
			<h3>Derniers échecs</h3>
			<ul>
				{#each outboxStats.recentFailures as item (item.id)}
					<li>
						<div class="failure-meta">
							<strong>{item.eventType}</strong>
							<span>→ {item.targetDomain}</span>
							<span class="attempts">({item.attempts} essais)</span>
						</div>
						{#if item.lastError}
							<p class="failure-error">{item.lastError}</p>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/if}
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
		justify-content: space-between;
		align-items: flex-start;
		gap: 12px;
		flex-wrap: wrap;
	}

	h2 {
		margin: 0;
		font-size: 1.1rem;
		color: #111827;
	}

	.subtitle {
		margin: 4px 0 0;
		font-size: 0.88rem;
		color: #6b7280;
	}

	.btn-retry {
		padding: 8px 14px;
		border-radius: 8px;
		border: 1px solid #dc2626;
		background: #fef2f2;
		color: #991b1b;
		font-weight: 600;
		font-size: 0.85rem;
		cursor: pointer;
	}

	.btn-retry:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.stats-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.stat-box {
		background: #f9fafb;
		border: 1px solid #e5e7eb;
		border-radius: 10px;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.stat-box.ok {
		background: #f0fdf4;
		border-color: #bbf7d0;
	}

	.stat-box.err {
		background: #fef2f2;
		border-color: #fecaca;
	}

	.stat-label {
		font-size: 0.8rem;
		color: #6b7280;
	}

	.stat-value {
		font-size: 1.3rem;
		color: #111827;
	}

	.failures-list h3 {
		margin: 0 0 8px;
		font-size: 0.92rem;
		color: #991b1b;
	}

	.failures-list ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.failures-list li {
		background: #fef2f2;
		border: 1px solid #fecaca;
		border-radius: 8px;
		padding: 10px 12px;
		font-size: 0.85rem;
	}

	.failure-meta {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		color: #111827;
	}

	.attempts {
		color: #6b7280;
	}

	.failure-error {
		margin: 4px 0 0;
		color: #991b1b;
		font-family: monospace;
		font-size: 0.8rem;
		word-break: break-word;
	}
</style>
