<!--
  @component SettingsInstance
  @domain settings/instance
  @description Onglet Paramètres > Instance : transparence sur l'instance (public/privé, amis, bannis), portabilité (.tar.gz) et migration fédérée de compte.
  @responsibilities
    - Assembler InstanceInfoCard, AccountArchiveCard et AccountMoveCard dans l'onglet Instance
-->
<script lang="ts">
	import InstanceInfoCard from './instance/InstanceInfoCard.svelte';
	import AccountArchiveCard from './instance/AccountArchiveCard.svelte';
	import AccountMoveCard from './instance/AccountMoveCard.svelte';
	import type { InstanceSettingsData } from '#lib/types/index.ts';

	interface Props {
		/** Paramètres globaux de l'instance */
		instanceSettings: InstanceSettingsData;
		/** Résumé réseau de l'instance (domaine, amis, bannis) */
		instanceOverview: {
			domain: string;
			friendInstances: Array<{
				domain: string;
				displayName: string | null;
				description: string | null;
			}>;
			bannedInstances: Array<{ domain: string; displayName: string | null }>;
		};
		/** Handle cible si ce compte a déjà migré */
		movedToHandle?: string | null;
		/** Ancien handle autorisé pour recevoir une migration */
		authorizedMoveFromHandle?: string | null;
	}

	let {
		instanceSettings,
		instanceOverview,
		movedToHandle = null,
		authorizedMoveFromHandle = null
	}: Props = $props();
</script>

<div class="settings-instance-container">
	<InstanceInfoCard
		domain={instanceOverview.domain}
		{instanceSettings}
		friendInstances={instanceOverview.friendInstances}
		bannedInstances={instanceOverview.bannedInstances}
	/>

	<AccountArchiveCard />

	<AccountMoveCard
		federationEnabled={Boolean(instanceSettings.federationSettings?.enabled)}
		{movedToHandle}
		{authorizedMoveFromHandle}
	/>
</div>

<style>
	.settings-instance-container {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
</style>
