<!--
  @component AdminFederationPage
  @domain admin
  @description Page d'administration dédiée à la fédération (activation, identité Ed25519 et gestion des instances amies).
  @responsibilities
  - Orchestrer FederationIdentityCard et FederationFriendsCard.
  - Afficher les retours de succès et d'erreur des actions serveur.
-->
<script lang="ts">
	import FederationIdentityCard from '#lib/components/admin/federation/FederationIdentityCard.svelte';
	import FederationFriendsCard from '#lib/components/admin/federation/FederationFriendsCard.svelte';
	import FederationCacheCard from '#lib/components/admin/federation/FederationCacheCard.svelte';
	import FederationOutboxCard from '#lib/components/admin/federation/FederationOutboxCard.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<div class="admin-page admin-federation-page">
	<header class="page-header">
		<h1 class="page-title">{t('admin.federation.pageTitle')}</h1>
		<p class="page-desc">
			{t('admin.federation.pageDesc')}
		</p>
	</header>

	{#if form?.message}
		<Alert variant={form.success ? 'success' : 'error'}>
			{form.message}
		</Alert>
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
		max-width: 900px;
	}
</style>
