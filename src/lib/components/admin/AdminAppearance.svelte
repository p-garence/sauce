<script lang="ts">
	/**
	 * @component AdminAppearance
	 * @domain Admin / Appearance
	 * @description Panneau d'administration de l'apparence globale de l'instance
	 * @responsibilities
	 * - Orchestrer la gestion des packs d'icônes intégrés (AdminIconsManager)
	 * - Orchestrer la gestion unifiée des Asset Packs de l'instance (icônes personnalisées et émojis)
	 */
	import type { InstanceSettingsData } from '#lib/types/index.ts';
	import AdminIconsManager from './AdminIconsManager.svelte';
	import AdminAssetPacksManager from './AdminAssetPacksManager.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Configuration actuelle des paramètres de l'instance */
		instanceSettings: InstanceSettingsData;
	}

	let { instanceSettings }: Props = $props();
</script>

<div class="appearance-container">
	<AdminIconsManager {instanceSettings} />
	<AdminAssetPacksManager kind="icon" title={t('admin.appearance.customIconPacksTitle')} />
	<AdminAssetPacksManager kind="emoji" title={t('admin.appearance.emojiPacksTitle')} />
</div>

<style>
	.appearance-container {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}
</style>
