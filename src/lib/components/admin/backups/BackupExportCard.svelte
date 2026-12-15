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
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.card-header h2 {
		margin: 0 0 4px 0;
		font-size: 1.2rem;
		font-weight: 600;
		color: #0f172a;
	}

	.card-header p {
		margin: 0;
		font-size: 0.88rem;
		color: #64748b;
	}

	.archive-contents-info {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 16px 20px;
	}

	.info-title {
		display: block;
		font-size: 0.88rem;
		font-weight: 600;
		color: #1e293b;
		margin-bottom: 8px;
	}

	.file-list {
		margin: 0;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		color: #475569;
		font-size: 0.85rem;
	}

	.export-actions {
		display: flex;
		align-items: center;
		gap: 16px;
		flex-wrap: wrap;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-family: inherit;
		font-size: 0.875rem;
		font-weight: 600;
		padding: 9px 16px;
		border-radius: 6px;
		cursor: pointer;
		text-decoration: none;
		transition: all 0.15s ease;
		border: 1px solid transparent;
		white-space: nowrap;
	}

	.btn-large {
		padding: 12px 24px;
		font-size: 0.95rem;
	}

	.btn-primary {
		background: #0f172a;
		color: #ffffff;
		border-color: #0f172a;
	}

	.btn-primary:hover {
		background: #1e293b;
	}

	.help-text {
		font-size: 0.82rem;
		color: #64748b;
	}
</style>
