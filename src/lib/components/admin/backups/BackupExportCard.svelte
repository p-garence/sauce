<script lang="ts">
	/**
	 * @component BackupExportCard
	 * @domain admin/backups
	 * @description Carte d'exportation directe des données brutes (.tar.gz).
	 */

	import { resolve } from '$app/paths';
	import { t } from '#lib/i18n/index.ts';

	let isDownloading = $state(false);
</script>

<div class="card export-card">
	<div class="card-header">
		<div>
			<h2>{t('admin.backups.export.title')}</h2>
			<p>
				{t('admin.backups.export.descPrefix')} <code>.tar.gz</code>.
			</p>
		</div>
	</div>

	<div class="archive-contents-info">
		<span class="info-title">{t('admin.backups.export.contentsTitle')}</span>
		<ul class="file-list">
			<li><strong>database.sql</strong> : {t('admin.backups.export.dbItem')}</li>
			<li>
				<strong>uploads/</strong> : {t('admin.backups.export.uploadsItem')}
			</li>
			<li>
				<strong>manifest.json</strong> : {t('admin.backups.export.manifestItem')}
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
				{t('admin.backups.export.generating')}
			{:else}
				{t('admin.backups.export.button')}
			{/if}
		</a>
		<span class="help-text">
			{t('admin.backups.export.helpText')}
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
