<script lang="ts">
	/**
	 * @component AdminGlobalActionsTab
	 * @domain Admin / Actions
	 * @description Onglet des actions globales et de développement / démonstration
	 * @responsibilities
	 * - Afficher les statistiques de haut niveau (utilisateurs, posts, stories, commentaires, instances)
	 * - Proposer des actions de seeding : génération d'utilisateurs, publications et clés d'invitation
	 */
	import { enhance } from '$app/forms';
	import { t } from '#lib/i18n/index.ts';

	export interface AdminStats {
		totalUsers: number;
		totalPosts: number;
		totalStories: number;
		totalComments: number;
		totalInstances: number;
	}

	interface Props {
		/** Statistiques globales de l'instance */
		stats: AdminStats;
	}

	let { stats }: Props = $props();
</script>

<section class="tab-section">
	<!-- STATS CARDS -->
	<div class="stats-grid">
		<div class="stat-card">
			<span class="stat-label">{t('admin.actions.statUsers')}</span>
			<span class="stat-value">{stats.totalUsers}</span>
		</div>
		<div class="stat-card">
			<span class="stat-label">{t('admin.actions.statPosts')}</span>
			<span class="stat-value">{stats.totalPosts}</span>
		</div>
		<div class="stat-card">
			<span class="stat-label">{t('admin.actions.statStories')}</span>
			<span class="stat-value">{stats.totalStories}</span>
		</div>
		<div class="stat-card">
			<span class="stat-label">{t('admin.actions.statComments')}</span>
			<span class="stat-value">{stats.totalComments}</span>
		</div>
		<div class="stat-card">
			<span class="stat-label">{t('admin.actions.statInstances')}</span>
			<span class="stat-value">{stats.totalInstances}</span>
		</div>
	</div>

	<div class="actions-grid">
		<!-- GÉNÉRATION UTILISATEURS -->
		<div class="action-card">
			<h3>{t('admin.actions.genUsersTitle')}</h3>
			<p class="action-desc">
				{t('admin.actions.genUsersDesc')}
			</p>
			<form
				method="POST"
				action="?/generateUsers"
				{@attach enhance()}
				onsubmit={(e) => {
					if (!confirm(t('admin.actions.genUsersConfirm'))) e.preventDefault();
				}}
			>
				<button class="btn btn-green">{t('admin.actions.genUsersButton')}</button>
			</form>
		</div>

		<!-- GÉNÉRATION POSTS -->
		<div class="action-card">
			<h3>{t('admin.actions.genPostsTitle')}</h3>
			<p class="action-desc">
				{t('admin.actions.genPostsDesc')}
			</p>
			<form
				method="POST"
				action="?/generatePosts"
				{@attach enhance()}
				onsubmit={(e) => {
					if (!confirm(t('admin.actions.genPostsConfirm'))) e.preventDefault();
				}}
			>
				<button class="btn btn-purple">{t('admin.actions.genPostsButton')}</button>
			</form>
		</div>

		<!-- GÉNÉRATION CLÉS D'INVITATION -->
		<div class="action-card">
			<h3>{t('admin.actions.genKeysTitle')}</h3>
			<p class="action-desc">
				{t('admin.actions.genKeysDesc')}
			</p>
			<form
				method="POST"
				action="?/generateKeys"
				{@attach enhance()}
				onsubmit={(e) => {
					if (!confirm(t('admin.actions.genKeysConfirm'))) e.preventDefault();
				}}
			>
				<button class="btn btn-blue">{t('admin.actions.genKeysButton')}</button>
			</form>
		</div>
	</div>
</section>

<style>
	.stats-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 16px;
		margin-bottom: 24px;
	}

	.stat-card {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.stat-label {
		font-size: 0.85rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.stat-value {
		font-size: 1.8rem;
		font-weight: bold;
		color: var(--text-primary);
	}

	.actions-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 20px;
	}

	.action-card {
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 20px;
		background: #fdfdfd;
	}

	.action-card h3 {
		margin: 0 0 8px 0;
		font-size: 1.1rem;
		color: var(--text-heading);
	}

	.action-desc {
		margin: 0 0 16px 0;
		font-size: 0.88rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.btn {
		padding: 8px 14px;
		border: none;
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		color: var(--text-on-accent);
		display: inline-flex;
		align-items: center;
		transition: opacity 0.15s ease;
	}

	.btn:hover {
		opacity: 0.9;
	}

	.btn-green {
		background: var(--success);
	}

	.btn-purple {
		background: #9333ea;
	}

	.btn-blue {
		background: var(--accent);
	}
</style>
