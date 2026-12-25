<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { formatBytes } from '#lib/utils/format.ts';
	import { t } from '#lib/i18n/index.ts';
	import { isOwner } from '#lib/permissions/roles.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
	let userIsOwner = $derived(isOwner(data.sessionUser?.role));
</script>

<!--
  @component AdminDashboardPage
  @domain admin
  @description Tableau de bord d'accueil de la console d'administration avec vue d'ensemble des métriques de l'instance.
  @responsibilities
    - Afficher les indicateurs de santé et d'activité de l'instance (membres, contenus, stockage)
    - Proposer des accès directs aux différentes sections de gestion
-->

<div class="dashboard-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.dashboard.title')}</h1>
			<p class="page-desc">
				{t('admin.dashboard.desc')}
			</p>
		</div>
	</header>

	<!-- CARTES DE MÉTRIQUES PRINCIPALES -->
	<div class="metrics-grid">
		<div class="metric-card">
			<span class="metric-label">{t('admin.dashboard.metricUsers')}</span>
			<div class="metric-value-row">
				<span class="metric-value">{data.totalUsers}</span>
			</div>
			<span class="metric-subtext">{t('admin.dashboard.metricUsersSub')}</span>
			<a href={resolve('admin/users')} class="metric-link">
				{t('admin.dashboard.metricUsersLink')}
			</a>
		</div>

		<div class="metric-card">
			<span class="metric-label">{t('admin.dashboard.metricPosts')}</span>
			<div class="metric-value-row">
				<span class="metric-value">{data.stats.totalPosts}</span>
			</div>
			<span class="metric-subtext">{t('admin.dashboard.metricPostsSub')}</span>
			<a href={resolve('admin/posts')} class="metric-link">
				{t('admin.dashboard.metricPostsLink')}
			</a>
		</div>

		<div class="metric-card">
			<span class="metric-label">{t('admin.dashboard.metricStories')}</span>
			<div class="metric-value-row">
				<span class="metric-value">{data.stats.totalStories}</span>
			</div>
			<span class="metric-subtext">{t('admin.dashboard.metricStoriesSub')}</span>

			<a href={resolve('admin/stories')} class="metric-link">
				{t('admin.dashboard.metricStoriesLink')}
			</a>
		</div>

		<div class="metric-card">
			<span class="metric-label">{t('admin.dashboard.metricStorage')}</span>
			<div class="metric-value-row">
				<span class="metric-value">
					{formatBytes(
						data.serverStorage.quotaBytes !== null
							? data.serverStorage.allocatedBytes
							: (data.serverStorage.totalAppBytes ?? 0)
					)}
				</span>
			</div>
			<span class="metric-subtext">
				{#if data.serverStorage.quotaSource === 'managed_unconfigured'}
					{t('admin.dashboard.metricStorageManagedUnconfigured', {
						count: data.serverStorage.uploadsCount ?? 0
					})}
				{:else if data.serverStorage.quotaBytes !== null}
					{t('admin.dashboard.metricStorageQuota', {
						quota: formatBytes(data.serverStorage.quotaBytes),
						free: formatBytes(data.serverStorage.freeDiskBytes)
					})}
				{:else}
					{t('admin.dashboard.metricStorageDisk', {
						free: formatBytes(data.serverStorage.freeDiskBytes ?? 0),
						count: data.serverStorage.uploadsCount ?? 0
					})}
				{/if}
			</span>

			<a href={resolve('admin/storage')} class="metric-link">
				{t('admin.dashboard.metricStorageLink')}
			</a>
		</div>
	</div>

	<!-- ALERTE ORPHELINS SI NÉCESSAIRE -->
	{#if data.orphans && data.orphans.orphanCount > 0}
		<div class="alert-banner warning">
			<div class="alert-content">
				<strong>{t('admin.dashboard.orphansTitle')}</strong>
				<p>
					{t('admin.dashboard.orphansDesc', {
						count: data.orphans.orphanCount,
						size: formatBytes(data.orphans.totalOrphanBytes)
					})}
				</p>
			</div>

			<a href={resolve('admin/storage')} class="alert-action-btn">
				{t('admin.dashboard.orphansAction')}
			</a>
		</div>
	{/if}

	<!-- NAVIGATION RAPIDE PAR GROUPES -->
	<div class="quick-access-section">
		<h2 class="section-title">{t('admin.dashboard.sectionsTitle')}</h2>
		<div class="quick-cards-grid">
			<a href={resolve('admin/users')} class="quick-card">
				<h3>{t('admin.layout.navUsers')}</h3>
				<p>{t('admin.dashboard.cardUsersDesc')}</p>
			</a>

			<a href={resolve('admin/permissions')} class="quick-card">
				<h3>{t('admin.layout.navPermissions')}</h3>
				<p>{t('admin.dashboard.cardPermissionsDesc')}</p>
			</a>

			<a href={resolve('admin/system-post')} class="quick-card">
				<h3>{t('admin.layout.navSystemPost')}</h3>
				<p>{t('admin.dashboard.cardSystemPostDesc')}</p>
			</a>

			<a href={resolve('admin/appearance')} class="quick-card">
				<h3>{t('admin.layout.navAppearance')}</h3>
				<p>{t('admin.dashboard.cardAppearanceDesc')}</p>
			</a>

			{#if userIsOwner}
				<a href={resolve('admin/backups')} class="quick-card">
					<h3>{t('admin.layout.navBackups')}</h3>
					<p>{t('admin.dashboard.cardBackupsDesc')}</p>
				</a>

				<a href={resolve('admin/updates')} class="quick-card">
					<h3>{t('admin.layout.navUpdates')}</h3>
					<p>{t('admin.dashboard.cardUpdatesDesc')}</p>
				</a>

				<a href={resolve('admin/actions')} class="quick-card">
					<h3>{t('admin.layout.navActions')}</h3>
					<p>{t('admin.dashboard.cardActionsDesc')}</p>
				</a>
			{/if}
		</div>
	</div>
</div>

<style>
	.dashboard-page {
		display: flex;
		flex-direction: column;
		gap: 28px;
	}

	/* MÉTRIQUES */
	.metric-card {
		padding: 18px 20px;
		box-shadow: var(--shadow-sm);
	}

	.metric-value-row {
		display: flex;
		align-items: baseline;
		margin: 4px 0 2px 0;
	}

	.metric-value {
		font-size: 1.85rem;
	}

	.metric-subtext {
		font-size: 0.8rem;
		color: var(--text-faint);
		flex: 1;
	}

	.metric-link {
		margin-top: 10px;
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--accent-text);
		text-decoration: none;
		display: inline-block;
	}
	.metric-link:hover {
		text-decoration: underline;
	}

	/* ALERTE */
	.alert-banner.warning {
		background: var(--warning-soft);
		border: 1px solid #fef3c7;
		border-left: 4px solid var(--warning);
		border-radius: var(--radius-md);
		padding: 16px 20px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.alert-content strong {
		display: block;
		font-size: 0.95rem;
		color: var(--warning-text);
		margin-bottom: 2px;
	}

	.alert-content p {
		margin: 0;
		font-size: 0.85rem;
		color: var(--warning-text);
	}

	.alert-action-btn {
		background: var(--warning);
		color: var(--text-on-accent);
		text-decoration: none;
		font-size: 0.85rem;
		font-weight: 600;
		padding: 8px 14px;
		border-radius: var(--radius-sm);
		white-space: nowrap;
		transition: background-color 0.15s ease;
	}
	.alert-action-btn:hover {
		background: var(--warning);
	}

	/* QUICK ACCESS */
	.quick-access-section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.section-title {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.quick-cards-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 14px;
	}

	.quick-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 18px;
		text-decoration: none;
		transition: all 0.15s ease;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.quick-card:hover {
		border-color: var(--border-strong);
		box-shadow: var(--shadow-sm);
		transform: translateY(-1px);
	}

	.quick-card h3 {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.quick-card p {
		margin: 0;
		font-size: 0.85rem;
		color: var(--text-muted);
		line-height: 1.4;
	}
</style>
