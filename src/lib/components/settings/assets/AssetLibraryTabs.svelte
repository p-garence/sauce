<!--
  @component AssetLibraryTabs
  @domain settings/assets
  @description Barre d'onglets pour basculer entre les créations personnelles et les packs sauvegardés d'autres utilisateurs.
  @responsibilities
    - Afficher les deux onglets « Mes créations » et « Sauvegardés »
    - Afficher le badge de comptage pour chaque catégorie
    - Déclencher le changement d'onglet actif
-->
<script lang="ts">
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant AssetLibraryTabs
	 */
	interface Props {
		/** Onglet actuellement actif */
		activeTab: 'owned' | 'saved';
		/** Nombre de créations détenues */
		ownedCount: number;
		/** Nombre de collections ou packs sauvegardés */
		savedCount: number;
		/** Libellé optionnel de l'élément (ex: "Packs", "Collections") */
		itemLabel?: string;
		/** Callback lors du changement d'onglet */
		onTabChange: (tab: 'owned' | 'saved') => void;
	}

	let { activeTab, ownedCount, savedCount, itemLabel, onTabChange }: Props = $props();
	const resolvedLabel = $derived(itemLabel ?? t('settings.icons.libraryItemLabelPlural'));
</script>

<div class="asset-tabs-bar">
	<button
		type="button"
		class={['tab-btn', { active: activeTab === 'owned' }]}
		onclick={() => onTabChange('owned')}
	>
		{t('settings.assets.tabOwned', { label: resolvedLabel })}
		<span class="count-badge">{ownedCount}</span>
	</button>
	<button
		type="button"
		class={['tab-btn', { active: activeTab === 'saved' }]}
		onclick={() => onTabChange('saved')}
	>
		{t('settings.assets.tabSaved')}
		<span class="count-badge">{savedCount}</span>
	</button>
</div>

<style>
	.asset-tabs-bar {
		display: flex;
		gap: 8px;
		margin-bottom: 16px;
		border-bottom: 1px solid var(--border-default);
		padding-bottom: 8px;
	}

	.count-badge {
		font-size: 0.75rem;
		padding: 1px 6px;
		border-radius: 10px;
		background: rgba(0, 0, 0, 0.08);
		font-weight: 600;
	}

	.tab-btn.active .count-badge {
		background: rgba(255, 255, 255, 0.25);
		color: var(--text-on-accent);
	}
</style>
