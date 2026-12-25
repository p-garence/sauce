<!--
  @component SettingsFeeds
  @domain settings/feeds
  @description Panneau de gestion des flux personnalisés (listage, création, modification, suppression).
  @responsibilities
    - Lister les flux configurés par l'utilisateur
    - Orchestrer le basculement entre la consultation et l'édition d'un flux
    - Piloter l'ouverture du formulaire de création d'un nouveau flux
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import type { StoreAlgorithmEntry, UserGroup, UserFeed } from '#lib/types/index.ts';
	import FeedConfigForm from './feeds/FeedConfigForm.svelte';
	import FeedItemCard from './feeds/FeedItemCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du panneau SettingsFeeds
	 */
	interface Props {
		/** Liste des flux configurés de l'utilisateur */
		feeds: UserFeed[];
		/** Groupes de l'utilisateur pour le filtrage par groupe */
		groups?: UserGroup[];
		/** Liste des tags tendances suggérés */
		trendingTags?: { name: string; count?: number }[];
		/** Algorithmes actifs dans le Store de l'instance */
		storeAlgorithms?: StoreAlgorithmEntry[];
		/** Données de retour d'action de formulaire SvelteKit */
		form?: { success?: boolean; message?: string } | null;
	}

	let { feeds, groups = [], trendingTags = [], storeAlgorithms = [], form }: Props = $props();

	let editingFeedId = $state<string | null>(null);
</script>

<SettingsCard title={t('settings.feeds.cardTitle')} description={t('settings.feeds.cardDesc')}>
	{#if form?.message}
		<div class="error-box">{form.message}</div>
	{/if}

	<div class="feed-list">
		{#each feeds as feed (feed.id)}
			{#if editingFeedId === feed.id}
				<div class="feed-card editing">
					<FeedConfigForm
						{feed}
						{feeds}
						{groups}
						{trendingTags}
						{storeAlgorithms}
						onCancel={() => (editingFeedId = null)}
						onSuccess={() => (editingFeedId = null)}
					/>
				</div>
			{:else}
				<FeedItemCard
					{feed}
					{feeds}
					{groups}
					{storeAlgorithms}
					canDelete={feeds.length > 1}
					onEdit={() => (editingFeedId = feed.id)}
				/>
			{/if}
		{/each}
	</div>

	<!-- FORMULAIRE DE CRÉATION -->
	{#if editingFeedId !== 'new'}
		<button class="btn-create" onclick={() => (editingFeedId = 'new')}>
			{t('settings.feeds.createNewButton')}
		</button>
	{:else}
		<div class="feed-card new-feed">
			<h3>{t('settings.feeds.newFeedHeading')}</h3>
			<FeedConfigForm
				feed={null}
				{feeds}
				{groups}
				{trendingTags}
				{storeAlgorithms}
				onCancel={() => (editingFeedId = null)}
				onSuccess={() => (editingFeedId = null)}
			/>
		</div>
	{/if}
</SettingsCard>

<style>
	.error-box {
		background: var(--danger-soft);
		color: var(--danger-hover);
		padding: 12px;
		border-radius: var(--radius-sm);
		margin-bottom: 16px;
		font-size: 0.9rem;
	}

	.feed-list {
		display: flex;
		flex-direction: column;
		gap: 16px;
		margin-bottom: 24px;
	}

	.feed-card {
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		background: var(--bg-page);
	}

	.feed-card.editing {
		background: var(--bg-surface);
		border-color: var(--accent);
		box-shadow: var(--shadow-md);
	}

	.feed-card.new-feed {
		background: var(--bg-surface);
		border: 2px dashed var(--accent);
		flex-direction: column;
		gap: 16px;
	}

	.feed-card.new-feed h3 {
		margin: 0;
		font-size: 1.15rem;
		color: var(--text-primary);
	}

	.btn-create {
		width: 100%;
		padding: 16px;
		background: var(--accent-soft);
		color: var(--accent);
		border: 2px dashed var(--accent-border);
		border-radius: var(--radius-lg);
		font-weight: bold;
		font-size: 1rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-create:hover {
		background: var(--accent-soft);
	}
</style>
