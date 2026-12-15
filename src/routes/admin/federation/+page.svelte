<!--
  @component AdminFederationPage
  @domain admin
  @description Page d'administration dédiée à la fédération (activation, identité Ed25519 et gestion des instances amies).
  @responsibilities
  - Orchestrer FederationIdentityCard et FederationFriendsCard.
  - Afficher les retours de succès et d'erreur des actions serveur.
-->
<script lang="ts">
	import FederationIdentityCard from '$lib/components/admin/federation/FederationIdentityCard.svelte';
	import FederationFriendsCard from '$lib/components/admin/federation/FederationFriendsCard.svelte';
	import FederationCacheCard from '$lib/components/admin/federation/FederationCacheCard.svelte';
	import FederationOutboxCard from '$lib/components/admin/federation/FederationOutboxCard.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="admin-federation-page">
	<header class="page-head">
		<h1>Fédération</h1>
		<p>Gérez l'identité publique de votre instance et vos connexions avec des serveurs amis.</p>
	</header>

	{#if form?.message}
		<div class="alert-box" class:success={form.success} class:error={!form.success}>
			{form.message}
		</div>
	{/if}

	<FederationIdentityCard
		manifest={data.manifest}
		isPublicInstance={data.isPublicInstance}
		federationEnabled={data.federationEnabled}
	/>

	<FederationFriendsCard
		instances={data.instances}
		federationActive={data.isPublicInstance && data.federationEnabled}
	/>

	<FederationOutboxCard
		outboxStats={data.outboxStats}
		federationActive={data.isPublicInstance && data.federationEnabled}
	/>

	<FederationCacheCard
		cacheConfig={data.cacheConfig}
		mediaCacheStats={data.mediaCacheStats}
		federationActive={data.isPublicInstance && data.federationEnabled}
	/>
</div>

<style>
	.admin-federation-page {
		display: flex;
		flex-direction: column;
		gap: 20px;
		max-width: 900px;
	}

	.page-head h1 {
		margin: 0;
		font-size: 1.5rem;
		color: #111827;
	}

	.page-head p {
		margin: 4px 0 0;
		font-size: 0.92rem;
		color: #6b7280;
	}

	.alert-box {
		padding: 12px 14px;
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 500;
	}

	.alert-box.success {
		background: #dcfce7;
		color: #166534;
		border: 1px solid #bbf7d0;
	}

	.alert-box.error {
		background: #fee2e2;
		color: #991b1b;
		border: 1px solid #fecaca;
	}
</style>
