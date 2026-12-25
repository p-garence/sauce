<script lang="ts">
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { formatBytes } from '#lib/utils/format.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { UserMediaIconSetItem, UserMediaEmojiSetItem } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant CustomAssetsMediaCard
	 */
	interface Props {
		/** Packs d'icônes personnalisés de l'utilisateur */
		iconSets?: UserMediaIconSetItem[];
		/** Collections d'émojis personnalisées de l'utilisateur */
		emojiSets?: UserMediaEmojiSetItem[];
	}

	let { iconSets = [], emojiSets = [] }: Props = $props();
</script>

<!--
  @component CustomAssetsMediaCard
  @domain settings/media
  @description Carte récapitulative de l'espace disque occupé par les packs d'icônes et d'émojis personnalisés.
  @responsibilities
    - Présenter la liste des packs d'icônes créés et leur poids
    - Présenter la liste des collections d'émojis créées et leur poids
    - Fournir les raccourcis de navigation vers les onglets de gestion dédiés
-->

<SettingsCard
	title={t('settings.media.customAssetsTitle')}
	description={t('settings.media.customAssetsDesc')}
>
	<div class="custom-assets-grid">
		<!-- Icon Sets -->
		<div class="asset-category-box">
			<div class="asset-category-header">
				<div class="asset-cat-title">
					<Icon name="status.palette" size={18} />
					<strong>{t('settings.media.iconPacksHeading', { count: iconSets.length })}</strong>
				</div>

				<a href={resolve('parametres?tab=icons')} class="link-manage">
					{t('settings.media.manageIconsLink')}
				</a>
			</div>
			{#if iconSets.length === 0}
				<p class="asset-empty">{t('settings.media.iconPacksEmpty')}</p>
			{:else}
				<div class="asset-items-list">
					{#each iconSets as set (set.id)}
						<div class="asset-row">
							<div class="asset-row-info">
								<span class="asset-name">{set.name}</span>
								<span class="asset-meta">
									{t('settings.media.iconCount', { count: set.iconCount })}
								</span>
							</div>
							<span class="asset-size">{formatBytes(set.totalSizeBytes)}</span>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Emoji Sets -->
		<div class="asset-category-box">
			<div class="asset-category-header">
				<div class="asset-cat-title">
					<Icon name="media.image" size={18} />
					<strong>{t('settings.media.emojiPacksHeading', { count: emojiSets.length })}</strong>
				</div>

				<a href={resolve('parametres?tab=emojis')} class="link-manage">
					{t('settings.media.manageEmojisLink')}
				</a>
			</div>
			{#if emojiSets.length === 0}
				<p class="asset-empty">{t('settings.media.emojiPacksEmpty')}</p>
			{:else}
				<div class="asset-items-list">
					{#each emojiSets as set (set.id)}
						<div class="asset-row">
							<div class="asset-row-info">
								<span class="asset-name">{set.name}</span>
								<span class="asset-meta">
									{t('settings.media.emojiCount', { count: set.emojiCount })}
								</span>
							</div>
							<span class="asset-size">{formatBytes(set.totalSizeBytes)}</span>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</SettingsCard>

<style>
	.custom-assets-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 16px;
	}

	@media (min-width: 640px) {
		.custom-assets-grid {
			grid-template-columns: 1fr 1fr;
		}
	}

	.asset-category-box {
		padding: 14px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.asset-category-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}

	.asset-cat-title {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.92rem;
		color: var(--text-primary);
	}

	.link-manage {
		font-size: 0.8rem;
		color: var(--accent);
		text-decoration: none;
		font-weight: 600;
	}

	.link-manage:hover {
		text-decoration: underline;
	}

	.asset-empty {
		font-size: 0.82rem;
		color: var(--text-faint);
		font-style: italic;
		margin: 6px 0;
	}

	.asset-items-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.asset-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 6px 10px;
		background: var(--bg-surface);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}

	.asset-row-info {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.asset-name {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-heading);
	}

	.asset-meta {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.asset-size {
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--text-secondary);
	}
</style>
