<script lang="ts">
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import type { InstanceSettingsData } from '#lib/types/index.ts';

	interface InstanceSummaryItem {
		domain: string;
		displayName: string | null;
		description?: string | null;
	}

	interface Props {
		/** Domaine canonique de l'instance locale */
		domain: string;
		/** Paramètres globaux de l'instance */
		instanceSettings: InstanceSettingsData;
		/** Liste des instances amies mutuelles */
		friendInstances: InstanceSummaryItem[];
		/** Liste des instances bannies par l'administration */
		bannedInstances: InstanceSummaryItem[];
	}

	let { domain, instanceSettings, friendInstances, bannedInstances }: Props = $props();

	let isPublicInstance = $derived(instanceSettings.privacySettings?.isPublicInstance !== false);
	let federationEnabled = $derived(Boolean(instanceSettings.federationSettings?.enabled));
	let instanceName = $derived(instanceSettings.generalSettings?.instanceName || domain);
	let instanceDescription = $derived(instanceSettings.generalSettings?.instanceDescription || '');
	let instanceIconUrl = $derived(instanceSettings.generalSettings?.instanceIconUrl || null);
	let hasInstanceRules = $derived(Boolean(instanceSettings.generalSettings?.instanceRules?.trim()));
</script>

<!--
  @component InstanceInfoCard
  @domain settings/instance
  @description Affiche les informations générales de l'instance (ouverture public/privé, état de la fédération, instances amies et instances bannies).
  @responsibilities
    - Présenter le nom, domaine, description et statut d'ouverture de l'instance
    - Lister de manière transparente les instances amies et les instances bannies par l'administration
-->

<SettingsCard title="Informations sur cette instance">
	<div class="instance-header">
		<div class="instance-brand">
			{#if instanceIconUrl}
				<img src={instanceIconUrl} alt={instanceName} class="instance-logo" />
			{/if}
			<div>
				<h3 class="instance-name">{instanceName}</h3>
				<span class="instance-domain">{domain}</span>
			</div>
		</div>
		<div class="status-pills">
			<span
				class={['pill', { 'pill-public': isPublicInstance, 'pill-private': !isPublicInstance }]}
			>
				{isPublicInstance ? 'Instance publique' : 'Instance privée'}
			</span>
			<span
				class={['pill', { 'pill-fed': federationEnabled, 'pill-isolated': !federationEnabled }]}
			>
				{federationEnabled ? 'Fédération active' : 'Instance isolée'}
			</span>
		</div>
	</div>

	{#if instanceDescription}
		<p class="instance-desc">{instanceDescription}</p>
	{/if}

	{#if hasInstanceRules}
		<div class="rules-action">
			<a href={resolve('regles')} class="btn-rules">Règles de l'instance</a>
		</div>
	{/if}

	<div class="network-grid">
		<div class="network-box">
			<h4 class="network-title">Instances amies ({friendInstances.length})</h4>
			{#if friendInstances.length === 0}
				<p class="network-empty">Aucune instance amie configurée pour le moment.</p>
			{:else}
				<ul class="network-list">
					{#each friendInstances as inst (inst.domain)}
						<li>
							<strong>{inst.displayName || inst.domain}</strong>
							<span class="domain-muted">{inst.domain}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		<div class="network-box">
			<h4 class="network-title">Instances bannies ({bannedInstances.length})</h4>
			{#if bannedInstances.length === 0}
				<p class="network-empty">Aucune instance bannie sur ce serveur.</p>
			{:else}
				<p class="network-hint">
					Aucune interaction ni transfert automatique d'abonnés n'est possible avec ces domaines.
				</p>
				<ul class="network-list banned-list">
					{#each bannedInstances as inst (inst.domain)}
						<li>
							<strong>{inst.domain}</strong>
							{#if inst.displayName && inst.displayName !== inst.domain}
								<span class="domain-muted">({inst.displayName})</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
</SettingsCard>

<style>
	.instance-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 12px;
		flex-wrap: wrap;
	}

	.instance-brand {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.instance-logo {
		width: 44px;
		height: 44px;
		border-radius: 10px;
		object-fit: cover;
		border: 1px solid var(--border-default);
		flex-shrink: 0;
	}

	.rules-action {
		margin-top: 12px;
	}

	.btn-rules {
		display: inline-flex;
		align-items: center;
		padding: 7px 14px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-primary);
		font-size: 0.84rem;
		font-weight: 600;
		text-decoration: none;
	}

	.instance-name {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.instance-domain {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.status-pills {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.pill {
		font-size: 0.76rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: var(--radius-full);
		border: 1px solid var(--border-default);
		background: var(--bg-page);
		color: var(--text-secondary);
	}

	.pill-public,
	.pill-fed {
		border-color: var(--accent);
		color: var(--accent-hover, var(--accent));
	}

	.instance-desc {
		margin: 10px 0 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.network-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 14px;
		margin-top: 16px;
	}

	.network-box {
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
	}

	.network-title {
		margin: 0 0 8px;
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.network-empty,
	.network-hint {
		margin: 0 0 8px;
		font-size: 0.82rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.network-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: 0.84rem;
	}

	.network-list li {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: baseline;
	}

	.banned-list strong {
		color: var(--danger-text);
	}

	.domain-muted {
		font-size: 0.78rem;
		color: var(--text-muted);
	}
</style>
