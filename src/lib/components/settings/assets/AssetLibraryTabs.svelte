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

	let { activeTab, ownedCount, savedCount, itemLabel = 'Packs', onTabChange }: Props = $props();
</script>

<div class="asset-tabs-bar">
	<button
		type="button"
		class={['tab-btn', { active: activeTab === 'owned' }]}
		onclick={() => onTabChange('owned')}
	>
		Mes {itemLabel}
		<span class="count-badge">{ownedCount}</span>
	</button>
	<button
		type="button"
		class={['tab-btn', { active: activeTab === 'saved' }]}
		onclick={() => onTabChange('saved')}
	>
		Sauvegardés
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

	.tab-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 14px;
		border-radius: 20px;
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		color: var(--text-secondary);
		font-size: 0.85rem;
		font-weight: 500;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.tab-btn:hover {
		background: var(--bg-subtle);
		color: var(--text-primary);
	}

	.tab-btn.active {
		background: var(--accent);
		color: #ffffff;
		border-color: var(--accent);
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
		color: #ffffff;
	}
</style>
