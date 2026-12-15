<script lang="ts">
	/**
	 * @component BackupExportCard
	 * @domain admin/backups
	 * @description Carte d'exportation directe des données brutes (.tar.gz).
	 */

	import { resolve } from '$app/paths';

	let isDownloading = $state(false);
</script>

<div class="card export-card">
	<div class="card-header">
		<div>
			<h2>Exporter les données brutes de l'instance</h2>
			<p>
				Générez et téléchargez immédiatement une archive complète au format <code>.tar.gz</code>.
			</p>
		</div>
	</div>

	<div class="archive-contents-info">
		<span class="info-title">Contenu inclus dans l'archive :</span>
		<ul class="file-list">
			<li><strong>database.sql</strong> : Dump SQL intégral de toutes les tables PostgreSQL.</li>
			<li>
				<strong>uploads/</strong> : L'ensemble des médias du serveur (photos, vidéos, audio, bannières,
				avatars).
			</li>
			<li>
				<strong>manifest.json</strong> : Métadonnées d'intégrité (date, version de l'instance, sommes
				de contrôle SHA-256).
			</li>
		</ul>
	</div>

	<div class="export-actions">
		<a
			href={resolve('/api/admin/backups/export' as unknown as '/admin')}
			download
			class="btn btn-primary btn-large"
			onclick={() => {
				isDownloading = true;
				setTimeout(() => (isDownloading = false), 6000);
			}}
		>
			{#if isDownloading}
				Génération de l'archive en cours...
			{:else}
				Exporter les données (.tar.gz)
			{/if}
		</a>
		<span class="help-text">
			Le téléchargement démarre dès que la base et les médias sont compressés.
		</span>
	</div>
</div>

<style>
	.card {
		padding: 24px;
		gap: 20px;
	}

	.archive-contents-info {
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		padding: 16px 20px;
	}

	.info-title {
		display: block;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-heading);
		margin-bottom: 8px;
	}

	.file-list {
		margin: 0;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		color: var(--text-secondary);
		font-size: 0.85rem;
	}

	.export-actions {
		display: flex;
		align-items: center;
		gap: 16px;
		flex-wrap: wrap;
	}

	.help-text {
		font-size: 0.82rem;
		color: var(--text-muted);
	}
</style>
