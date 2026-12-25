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
	import { t } from '#lib/i18n/index.ts';
	import type { FederationOutboxStats } from '#lib/types/index.ts';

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
			<h2>{t('admin.federation.outbox.title')}</h2>
			<p class="subtitle">
				{t('admin.federation.outbox.subtitle')}
			</p>
		</div>
		{#if outboxStats.failed > 0}
			<form
				method="POST"
				action="?/retryOutbox"
				{@attach enhance(() => {
					isRetrying = true;
					return async ({ update }) => {
						await update();
						isRetrying = false;
					};
				})}
			>
				<button type="submit" class="btn-retry" disabled={isRetrying || !federationActive}>
					{isRetrying
						? t('admin.federation.outbox.retrying')
						: t('admin.federation.outbox.retryButton', { count: outboxStats.failed })}
				</button>
			</form>
		{/if}
	</div>

	<div class="stats-grid">
		<div class="stat-box">
			<span class="stat-label">{t('admin.federation.outbox.pending')}</span>
			<strong class="stat-value">{outboxStats.pending + outboxStats.processing}</strong>
		</div>
		<div class="stat-box ok">
			<span class="stat-label">{t('admin.federation.outbox.sent')}</span>
			<strong class="stat-value">{outboxStats.sent}</strong>
		</div>
		<div class={['stat-box', { err: outboxStats.failed > 0 }]}>
			<span class="stat-label">{t('admin.federation.outbox.failed')}</span>
			<strong class="stat-value">{outboxStats.failed}</strong>
		</div>
	</div>

	{#if outboxStats.recentFailures.length > 0}
		<div class="failures-list">
			<h3>{t('admin.federation.outbox.recentFailures')}</h3>
			<ul>
				{#each outboxStats.recentFailures as item (item.id)}
					<li>
						<div class="failure-meta">
							<strong>{item.eventType}</strong>
							<span>→ {item.targetDomain}</span>
							<span class="attempts">
								{t('admin.federation.outbox.attempts', { count: item.attempts })}
							</span>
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
	.btn-retry {
		padding: 8px 14px;
		border-radius: var(--radius-md);
		border: 1px solid var(--danger);
		background: var(--danger-soft);
		color: var(--danger-text);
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
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.stat-box.ok {
		background: var(--success-soft);
		border-color: var(--success-border);
	}

	.stat-box.err {
		background: var(--danger-soft);
		border-color: var(--danger-border);
	}

	.stat-label {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.stat-value {
		font-size: 1.3rem;
		color: var(--text-primary);
	}

	.failures-list h3 {
		margin: 0 0 8px;
		font-size: 0.92rem;
		color: var(--danger-text);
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
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		border-radius: var(--radius-md);
		padding: 10px 12px;
		font-size: 0.85rem;
	}

	.failure-meta {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		color: var(--text-primary);
	}

	.attempts {
		color: var(--text-muted);
	}

	.failure-error {
		margin: 4px 0 0;
		color: var(--danger-text);
		font-family: monospace;
		font-size: 0.8rem;
		word-break: break-word;
	}
</style>
