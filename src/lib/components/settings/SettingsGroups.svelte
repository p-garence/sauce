<!--
  @component SettingsGroups
  @domain settings/groups
  @description Panneau de gestion des groupes d'utilisateurs (visibilité ciblée et filtres de flux).
  @responsibilities
    - Présenter la liste des groupes créés
    - Orchestrer le basculement en mode édition
    - Intégrer le formulaire de création
-->
<script lang="ts">
	import type { UserGroup } from '#lib/types/index.ts';
	import GroupCreateCard from './groups/GroupCreateCard.svelte';
	import GroupItemCard from './groups/GroupItemCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant SettingsGroups
	 */
	interface Props {
		/** Liste des groupes de l'utilisateur */
		groups?: UserGroup[];
	}

	let { groups = [] }: Props = $props();

	let editingGroupId = $state<string | null>(null);
</script>

<div class="settings-section">
	<h2>{t('settings.groups.title')}</h2>
	<p class="description">
		{t('settings.groups.description')}
	</p>

	<!-- LISTE DES GROUPES -->
	<div class="groups-list">
		<h3>{t('settings.groups.existingHeading', { count: groups.length })}</h3>

		{#if groups.length === 0}
			<div class="empty-state">{t('settings.groups.empty')}</div>
		{/if}

		{#each groups as group (group.id)}
			<GroupItemCard
				{group}
				isEditing={editingGroupId === group.id}
				onStartEdit={() => (editingGroupId = group.id)}
				onCancelEdit={() => (editingGroupId = null)}
			/>
		{/each}
	</div>

	<!-- FORMULAIRE DE CRÉATION -->
	<GroupCreateCard />
</div>

<style>
	.settings-section {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}
	h2 {
		margin: 0;
		font-size: 1.5rem;
		color: var(--text-heading);
	}
	h3 {
		margin: 0 0 16px 0;
		font-size: 1.1rem;
		color: var(--text-secondary);
	}
	.description {
		color: var(--text-muted);
		margin: -16px 0 0 0;
		font-size: 0.95rem;
		line-height: 1.5;
	}
	.groups-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
</style>
