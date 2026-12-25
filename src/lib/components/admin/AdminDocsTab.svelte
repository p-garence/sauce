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

	const vitrineBase = (
		PUBLIC_VITRINE_URL || 'https://sauce-et-ail.delicieux-squelette.xyz'
	).replace(/\/+$/, '');
	const wikiUrl = `${vitrineBase}/wiki/`;
</script>

<section class="tab-section docs-section">
	<div class="docs-banner">
		<div>
			<h2>Documentation & Wiki Sauce Social</h2>
			<p class="action-desc">
				Guide d'utilisation, guide d'administration, auto-hébergement et documentation développeur
				centralisés sur le Wiki officiel.
			</p>
		</div>
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a href={wikiUrl} target="_blank" rel="noopener noreferrer" class="btn btn-blue">
			Ouvrir le Wiki officiel ↗
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>

	<div class="docs-cards-grid">
		<div class="doc-card">
			<h3>Modération & Administration</h3>
			<p>
				Bannissement révoquant immédiatement toutes les sessions actives. Attribution des rôles
				admin et gestion des suppressions en cascade avec purge des médias disque.
			</p>
		</div>

		<div class="doc-card">
			<h3>Médias & Quotas de Stockage</h3>
			<p>
				Quota par utilisateur (2 Go par défaut) modifiable depuis l'onglet Utilisateurs. Compression
				automatique WebP / H.264 et scanner d'orphelins.
			</p>
		</div>

		<div class="doc-card">
			<h3>Sauvegardes & Migration</h3>
			<p>
				Export complet PostgreSQL + médias en archive portable, sauvegardes automatiques WebDAV et
				restauration en un clic depuis l'onglet Sauvegardes.
			</p>
		</div>

		<div class="doc-card">
			<h3>Commandes Utiles (développeur)</h3>
			<ul class="code-list">
				<li><code>npm run dev</code> : Serveur de développement SvelteKit</li>
				<li><code>npm run check</code> : Diagnostic Svelte 5 / TypeScript</li>
				<li><code>npm run lint</code> : Vérification Prettier & ESLint</li>
				<li><code>npm run test:e2e</code> : Tests Playwright bout en bout</li>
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
