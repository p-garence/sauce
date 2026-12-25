<script lang="ts">
	/**
	 * @component AdminDocsTab
	 * @domain Admin / Docs
	 * @description Onglet de présentation et d'accès rapide au Wiki unifié de la vitrine Sauce Social
	 * @responsibilities
	 * - Proposer un lien direct vers la documentation unifiée hébergée sur la vitrine (/wiki/)
	 * - Résumer les points d'administration clés de l'instance
	 */
	import { PUBLIC_VITRINE_URL } from '$app/env/public';
	import { t } from '#lib/i18n/index.ts';

	const vitrineBase = (
		PUBLIC_VITRINE_URL || 'https://sauce-et-ail.delicieux-squelette.xyz'
	).replace(/\/+$/, '');
	const wikiUrl = `${vitrineBase}/wiki/`;
</script>

<section class="tab-section docs-section">
	<div class="docs-banner">
		<div>
			<h2>{t('admin.docs.bannerTitle')}</h2>
			<p class="action-desc">
				{t('admin.docs.bannerDesc')}
			</p>
		</div>
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a href={wikiUrl} target="_blank" rel="noopener noreferrer" class="btn btn-blue">
			{t('admin.docs.openWiki')}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>

	<div class="docs-cards-grid">
		<div class="doc-card">
			<h3>{t('admin.docs.cardModTitle')}</h3>
			<p>
				{t('admin.docs.cardModDesc')}
			</p>
		</div>

		<div class="doc-card">
			<h3>{t('admin.docs.cardMediaTitle')}</h3>
			<p>
				{t('admin.docs.cardMediaDesc')}
			</p>
		</div>

		<div class="doc-card">
			<h3>{t('admin.docs.cardBackupsTitle')}</h3>
			<p>
				{t('admin.docs.cardBackupsDesc')}
			</p>
		</div>

		<div class="doc-card">
			<h3>{t('admin.docs.cardDevTitle')}</h3>
			<ul class="code-list">
				<li><code>npm run dev</code> : {t('admin.docs.cmdDev')}</li>
				<li><code>npm run check</code> : {t('admin.docs.cmdCheck')}</li>
				<li><code>npm run lint</code> : {t('admin.docs.cmdLint')}</li>
				<li><code>npm run test:e2e</code> : {t('admin.docs.cmdE2e')}</li>
			</ul>
		</div>
	</div>
</section>

<style>
	.docs-banner {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 16px;
		background: var(--info-soft);
		border: 1px solid var(--info-border);
		border-radius: 10px;
		padding: 20px;
		margin-bottom: 24px;
	}

	.docs-banner h2 {
		margin: 0 0 6px 0;
		font-size: 1.25rem;
		color: var(--accent-text);
	}

	.action-desc {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.docs-cards-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 16px;
	}

	.doc-card {
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 18px;
		background: var(--bg-page);
	}

	.doc-card h3 {
		margin: 0 0 8px 0;
		font-size: 1rem;
		color: var(--text-primary);
	}

	.doc-card p {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.code-list {
		margin: 0;
		padding-left: 18px;
		font-size: 0.85rem;
		color: var(--text-secondary);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.code-list code {
		background: var(--bg-hover);
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		font-family: monospace;
	}

	.btn {
		padding: 8px 14px;
		border: none;
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		color: var(--text-on-accent);
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		transition: opacity 0.15s ease;
	}

	.btn:hover {
		opacity: 0.9;
	}

	.btn-blue {
		background: var(--accent);
	}
</style>
