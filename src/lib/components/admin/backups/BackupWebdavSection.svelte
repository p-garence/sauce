<script lang="ts">
	/**
	 * @component BackupWebdavSection
	 * @domain admin/backups
	 * @description Liste et actions des destinations de sauvegarde automatique WebDAV.
	 */

	import { enhance } from '$app/forms';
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
			<h2>Sauvegardes automatiques chiffrées dans le Cloud (WebDAV)</h2>
			<p>
				Chaque sauvegarde est isolée dans son propre sous-dossier dédié (avec ses fragments
				chiffrés) pour un import simplifié.
			</p>
		</div>
		<button type="button" class="btn btn-primary" onclick={onCreate}>
			Créer une configuration
		</button>
	</div>

	{#if configs.length === 0}
		<div class="empty-state">
			<p>Aucune configuration de sauvegarde automatique n'a été créée pour le moment.</p>
			<button type="button" class="btn btn-primary mt-12" onclick={onCreate}>
				Créer ma première configuration WebDAV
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
									{cfg.enabled ? 'Active' : 'En pause'}
								</span>
								<span class="badge badge-outline">
									{#if cfg.frequency === 'daily'}
										Quotidienne
									{:else if cfg.frequency === 'weekly'}
										Hebdomadaire
									{:else}
										Manuelle
									{/if}
								</span>
								<span class="badge badge-outline">
									Rétention : {cfg.retentionCount} dossiers
								</span>
								{#if cfg.chunkSizeMb > 0}
									<span class="badge badge-info">
										Fragments {cfg.chunkSizeMb} Mo
									</span>
								{:else}
									<span class="badge badge-outline"> Archive unique </span>
								{/if}
							</div>
						</div>

						<div class="config-url">
							<code>{cfg.webdavUrl || 'URL non configurée'}</code>
						</div>

						<div class="config-meta">
							<span>Dernière sauvegarde : <strong>{formatBackupDate(cfg.lastRunAt)}</strong></span>
							{#if cfg.lastRunStatus === 'running'}
								<span class="status-indicator status-running">Sauvegarde en cours...</span>
							{:else if cfg.lastRunStatus === 'success'}
								<span class="status-indicator status-ok">Succès</span>
							{:else if cfg.lastRunStatus === 'error'}
								<span class="status-indicator status-err">Échec</span>
							{/if}
						</div>

						{#if cfg.lastRunError}
							<div class="error-box">
								<strong>Dernière erreur :</strong>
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
							use:enhance={() => {
								onTriggerBackup(cfg.id);
								return async ({ update }) => {
									await update();
								};
							}}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-primary btn-sm"
								disabled={cfg.lastRunStatus === 'running' || !cfg.webdavUrl}
							>
								{cfg.lastRunStatus === 'running'
									? 'Traitement en cours...'
									: 'Sauvegarder maintenant'}
							</button>
						</form>

						<!-- 2. TESTER -->
						<form
							method="POST"
							action="?/testConnection"
							use:enhance={() => {
								loadingAction = `test_${cfg.id}`;
								onClearTestFeedback();
								return async ({ update }) => {
									loadingAction = null;
									await update();
								};
							}}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-secondary btn-sm"
								disabled={cfg.lastRunStatus === 'running' ||
									loadingAction === `test_${cfg.id}` ||
									!cfg.webdavUrl}
							>
								{loadingAction === `test_${cfg.id}` ? 'Test...' : 'Tester'}
							</button>
						</form>

						<!-- 3. ACTIVER / DÉSACTIVER -->
						<form
							method="POST"
							action="?/toggleEnabled"
							use:enhance={() => {
								loadingAction = `toggle_${cfg.id}`;
								return async ({ update }) => {
									loadingAction = null;
									await update();
								};
							}}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<input type="hidden" name="enabled" value={cfg.enabled ? 'false' : 'true'} />
							<button
								type="submit"
								class="btn btn-sm {cfg.enabled ? 'btn-toggle-active' : 'btn-toggle-paused'}"
								disabled={cfg.lastRunStatus === 'running' || loadingAction === `toggle_${cfg.id}`}
							>
								{cfg.enabled ? 'Désactiver' : 'Activer'}
							</button>
						</form>

						<!-- 4. MODIFIER -->
						<button
							type="button"
							class="btn btn-secondary btn-sm"
							onclick={() => onEdit(cfg)}
							disabled={cfg.lastRunStatus === 'running'}
						>
							Modifier
						</button>

						<!-- 5. SUPPRIMER -->
						<form
							method="POST"
							action="?/deleteConfig"
							use:enhance={({ cancel }) => {
								if (!confirm(`Supprimer définitivement la configuration "${cfg.name}" ?`)) {
									cancel();
									return;
								}
								return async ({ update }) => {
									await update();
								};
							}}
						>
							<input type="hidden" name="id" value={cfg.id} />
							<button
								type="submit"
								class="btn btn-icon-danger btn-sm"
								title="Supprimer cette configuration"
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
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		padding: 24px;
		display: flex;
		flex-direction: column;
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
		color: #0f172a;
	}

	.section-header-row p {
		margin: 0;
		font-size: 0.88rem;
		color: #64748b;
	}

	.configs-list {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.config-card {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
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
		border-left: 4px solid #cbd5e1;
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
		color: #0f172a;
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
		border-radius: 9999px;
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.badge-success {
		background: #dcfce7;
		color: #166534;
	}

	.badge-neutral {
		background: #e2e8f0;
		color: #475569;
	}

	.badge-info {
		background: #e0f2fe;
		color: #0369a1;
	}

	.badge-outline {
		background: #ffffff;
		border: 1px solid #cbd5e1;
		color: #64748b;
	}

	.config-url code {
		font-family: monospace;
		font-size: 0.82rem;
		color: #475569;
		background: #ffffff;
		padding: 4px 8px;
		border: 1px solid #e2e8f0;
		border-radius: 4px;
		word-break: break-all;
	}

	.config-meta {
		font-size: 0.82rem;
		color: #64748b;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.status-indicator {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 1px 6px;
		border-radius: 4px;
	}

	.status-ok {
		background: #dcfce7;
		color: #166534;
	}

	.status-err {
		background: #fee2e2;
		color: #991b1b;
	}

	.status-running {
		background: #e0f2fe;
		color: #0369a1;
	}

	.error-box {
		background: #fef2f2;
		border: 1px solid #fecaca;
		border-radius: 6px;
		padding: 8px 12px;
		font-size: 0.8rem;
		color: #991b1b;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.test-feedback {
		padding: 8px 12px;
		border-radius: 6px;
		font-size: 0.82rem;
		line-height: 1.4;
	}

	.feedback-success {
		background: #f0fdf4;
		border: 1px solid #bbf7d0;
		color: #166534;
	}

	.feedback-error {
		background: #fef2f2;
		border: 1px solid #fecaca;
		color: #991b1b;
	}

	.config-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.empty-state {
		padding: 40px 16px;
		text-align: center;
		color: #64748b;
		background: #f8fafc;
		border: 1px dashed #cbd5e1;
		border-radius: 8px;
	}

	.mt-12 {
		margin-top: 12px;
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

	.btn-sm {
		font-size: 0.8rem;
		padding: 7px 12px;
	}

	.btn-primary {
		background: #0f172a;
		color: #ffffff;
		border-color: #0f172a;
	}

	.btn-primary:hover:not(:disabled) {
		background: #1e293b;
	}

	.btn-secondary {
		background: #ffffff;
		color: #334155;
		border-color: #cbd5e1;
	}

	.btn-secondary:hover:not(:disabled) {
		background: #f8fafc;
	}

	.btn-toggle-active {
		background: #f0fdf4;
		color: #166534;
		border-color: #bbf7d0;
	}

	.btn-toggle-paused {
		background: #f8fafc;
		color: #64748b;
		border-color: #cbd5e1;
	}

	.btn-icon-danger {
		background: #ffffff;
		color: #94a3b8;
		border-color: #e2e8f0;
		padding: 7px 10px;
	}

	.btn-icon-danger:hover {
		color: #ef4444;
		border-color: #fca5a5;
		background: #fef2f2;
	}

	.btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
