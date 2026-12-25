<script lang="ts">
	/**
	 * @component BackupWebdavSection
	 * @domain admin/backups
	 * @description Liste et actions des destinations de sauvegarde automatique WebDAV.
	 */

	import { enhance } from '$app/forms';
	import { t } from '#lib/i18n/index.ts';
	import { formatBackupDate, type BackupConfigItem } from './types';

	interface Props {
		configs: BackupConfigItem[];
		testFeedback: { configId: string; success: boolean; message: string } | null;
		onCreate: () => void;
		onEdit: (cfg: BackupConfigItem) => void;
		onTriggerBackup: (configId: string) => void;
		onClearTestFeedback: () => void;
	}

	let { configs, testFeedback, onCreate, onEdit, onTriggerBackup, onClearTestFeedback }: Props =
		$props();

	let loadingAction = $state<string | null>(null);
</script>

<div class="card">
	<div class="section-header-row">
		<div>
			<h2>{t('admin.backups.webdavSection.title')}</h2>
			<p>
				{t('admin.backups.webdavSection.desc')}
			</p>
		</div>
		<button type="button" class="btn btn-primary" onclick={onCreate}>
			{t('admin.backups.webdavSection.createButton')}
		</button>
	</div>

	{#if configs.length === 0}
		<div class="empty-state">
			<p>{t('admin.backups.webdavSection.emptyText')}</p>
			<button type="button" class="btn btn-primary mt-12" onclick={onCreate}>
				{t('admin.backups.webdavSection.createFirstButton')}
			</button>
		</div>
	{:else}
		<div class="configs-list">
			{#each configs as cfg (cfg.id)}
				<div class="config-card {cfg.enabled ? 'is-enabled' : 'is-disabled'}">
					<div class="config-main">
						<div class="config-title-row">
							<h3 class="config-name">{cfg.name}</h3>
							<div class="badges-row">
								<span class="badge {cfg.enabled ? 'badge-success' : 'badge-neutral'}">
									{cfg.enabled
										? t('admin.backups.webdavSection.statusActive')
										: t('admin.backups.webdavSection.statusPaused')}
								</span>
								<span class="badge badge-outline">
									{#if cfg.frequency === 'daily'}
										{t('admin.backups.webdavSection.freqDaily')}
									{:else if cfg.frequency === 'weekly'}
										{t('admin.backups.webdavSection.freqWeekly')}
									{:else}
										{t('admin.backups.webdavSection.freqManual')}
									{/if}
								</span>
								<span class="badge badge-outline">
									{t('admin.backups.webdavSection.retentionBadge', { count: cfg.retentionCount })}
								</span>
								{#if cfg.chunkSizeMb > 0}
									<span class="badge badge-info">
										{t('admin.backups.webdavSection.chunksBadge', { size: cfg.chunkSizeMb })}
									</span>
								{:else}
									<span class="badge badge-outline">
										{t('admin.backups.webdavSection.singleArchiveBadge')}
									</span>
								{/if}
							</div>
						</div>

						<div class="config-url">
							<code>{cfg.webdavUrl || t('admin.backups.webdavSection.urlMissing')}</code>
						</div>

						<div class="config-meta">
							<span>
								{t('admin.backups.webdavSection.lastRunLabel')}
								<strong>{formatBackupDate(cfg.lastRunAt)}</strong>
							</span>
							{#if cfg.lastRunStatus === 'running'}
								<span class="status-indicator status-running">
									{t('admin.backups.webdavSection.runStatusRunning')}
								</span>
							{:else if cfg.lastRunStatus === 'success'}
								<span class="status-indicator status-ok">
									{t('admin.backups.webdavSection.runStatusSuccess')}
								</span>
							{:else if cfg.lastRunStatus === 'error'}
								<span class="status-indicator status-err">
									{t('admin.backups.webdavSection.runStatusError')}
								</span>
							{/if}
						</div>

						{#if cfg.lastRunError}
							<div class="error-box">
								<strong>{t('admin.backups.webdavSection.lastErrorLabel')}</strong>
								<span>{cfg.lastRunError}</span>
							</div>
						{/if}

						{#if testFeedback && testFeedback.configId === cfg.id}
							<div
								class="test-feedback {testFeedback.success ? 'feedback-success' : 'feedback-error'}"
							>
								<span>{testFeedback.message}</span>
							</div>
						{/if}
					</div>

					<div class="config-actions">
						<!-- 1. SAUVEGARDER MAINTENANT -->
						<form
							method="POST"
							action="?/triggerBackup"
							{@attach enhance(() => {
								onTriggerBackup(cfg.id);
								return async ({ update }) => {
									await update();
								};
							})}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-primary btn-sm"
								disabled={cfg.lastRunStatus === 'running' || !cfg.webdavUrl}
							>
								{cfg.lastRunStatus === 'running'
									? t('admin.backups.webdavSection.processing')
									: t('admin.backups.webdavSection.backupNow')}
							</button>
						</form>

						<!-- 2. TESTER -->
						<form
							method="POST"
							action="?/testConnection"
							{@attach enhance(() => {
								loadingAction = `test_${cfg.id}`;
								onClearTestFeedback();
								return async ({ update }) => {
									loadingAction = null;
									await update();
								};
							})}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-secondary btn-sm"
								disabled={cfg.lastRunStatus === 'running' ||
									loadingAction === `test_${cfg.id}` ||
									!cfg.webdavUrl}
							>
								{loadingAction === `test_${cfg.id}`
									? t('admin.backups.webdavSection.testing')
									: t('admin.backups.webdavSection.testButton')}
							</button>
						</form>

						<!-- 3. ACTIVER / DÉSACTIVER -->
						<form
							method="POST"
							action="?/toggleEnabled"
							{@attach enhance(() => {
								loadingAction = `toggle_${cfg.id}`;
								return async ({ update }) => {
									loadingAction = null;
									await update();
								};
							})}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<input type="hidden" name="enabled" value={cfg.enabled ? 'false' : 'true'} />
							<button
								type="submit"
								class="btn btn-sm {cfg.enabled ? 'btn-toggle-active' : 'btn-toggle-paused'}"
								disabled={cfg.lastRunStatus === 'running' || loadingAction === `toggle_${cfg.id}`}
							>
								{cfg.enabled
									? t('admin.backups.webdavSection.disable')
									: t('admin.backups.webdavSection.enable')}
							</button>
						</form>

						<!-- 4. MODIFIER -->
						<button
							type="button"
							class="btn btn-secondary btn-sm"
							onclick={() => onEdit(cfg)}
							disabled={cfg.lastRunStatus === 'running'}
						>
							{t('admin.backups.webdavSection.edit')}
						</button>

						<!-- 5. SUPPRIMER -->
						<form
							method="POST"
							action="?/deleteConfig"
							{@attach enhance(({ cancel }) => {
								if (!confirm(t('admin.backups.webdavSection.deleteConfirm', { name: cfg.name }))) {
									cancel();
									return;
								}
								return async ({ update }) => {
									await update();
								};
							})}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-icon-danger btn-sm"
								title={t('admin.backups.webdavSection.deleteTitle')}
								disabled={cfg.lastRunStatus === 'running'}
							>
								✕
							</button>
						</form>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.card {
		padding: 24px;
		gap: 20px;
	}

	.section-header-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.section-header-row h2 {
		margin: 0 0 4px 0;
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.section-header-row p {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-muted);
	}

	.configs-list {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.config-card {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 20px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
		flex-wrap: wrap;
	}

	.config-card.is-enabled {
		border-left: 4px solid #10b981;
	}

	.config-card.is-disabled {
		border-left: 4px solid var(--border-strong);
		opacity: 0.85;
	}

	.config-main {
		flex: 1;
		min-width: 280px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.config-title-row {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}

	.config-name {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.badges-row {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}

	.badge {
		font-size: 0.72rem;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-full);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.badge-success {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.badge-neutral {
		background: var(--bg-hover);
		color: var(--text-secondary);
	}

	.badge-info {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.badge-outline {
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-muted);
	}

	.config-url code {
		font-family: monospace;
		font-size: 0.82rem;
		color: var(--text-secondary);
		background: var(--bg-surface);
		padding: 4px 8px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-xs);
		word-break: break-all;
	}

	.config-meta {
		font-size: 0.82rem;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.status-indicator {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 1px 6px;
		border-radius: var(--radius-xs);
	}

	.status-ok {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.status-err {
		background: var(--danger-soft);
		color: var(--danger-text);
	}

	.status-running {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.error-box {
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		border-radius: var(--radius-sm);
		padding: 8px 12px;
		font-size: 0.8rem;
		color: var(--danger-text);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.test-feedback {
		padding: 8px 12px;
		border-radius: var(--radius-sm);
		font-size: 0.82rem;
		line-height: 1.4;
	}

	.feedback-success {
		background: var(--success-soft);
		border: 1px solid var(--success-border);
		color: var(--success-text);
	}

	.feedback-error {
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		color: var(--danger-text);
	}

	.config-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.mt-12 {
		margin-top: 12px;
	}

	.btn-toggle-active {
		background: var(--success-soft);
		color: var(--success-text);
		border-color: var(--success-border);
	}

	.btn-toggle-paused {
		background: var(--bg-subtle);
		color: var(--text-muted);
		border-color: var(--border-strong);
	}

	.btn-icon-danger {
		background: var(--bg-surface);
		color: var(--text-faint);
		border-color: var(--border-default);
		padding: 7px 10px;
	}

	.btn-icon-danger:hover {
		color: var(--danger);
		border-color: var(--danger-border);
		background: var(--danger-soft);
	}
</style>
