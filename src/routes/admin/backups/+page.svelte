<!--
  @component AdminBackupsPage
  @domain admin/backups
  @description Page de gestion des sauvegardes : export direct, clé maîtresse masquée, gestion
  de destinations WebDAV multiples (dossiers dédiés), et section d'importation/restauration de dossiers avec parts.
-->
<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { formatBytes } from '$lib/utils/format';
	import BackupKeyCard from '$lib/components/admin/backups/BackupKeyCard.svelte';
	import BackupExportCard from '$lib/components/admin/backups/BackupExportCard.svelte';
	import BackupWebdavSection from '$lib/components/admin/backups/BackupWebdavSection.svelte';
	import BackupWebdavModal from '$lib/components/admin/backups/BackupWebdavModal.svelte';
	import BackupImportCard from '$lib/components/admin/backups/BackupImportCard.svelte';
	import type { BackupConfigItem, RestoreStatusState } from '$lib/components/admin/backups/types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	let configs = $state<BackupConfigItem[]>([]);
	let restoreStatus = $state<RestoreStatusState | null>(null);

	$effect.pre(() => {
		configs = data.configs as BackupConfigItem[];
		restoreStatus = (data.restoreStatus as RestoreStatusState | null) ?? null;
	});

	let testFeedback = $state<{ configId: string; success: boolean; message: string } | null>(null);
	let isRestoring = $state(false);
	let importFeedback = $state<{ success: boolean; message: string } | null>(null);

	// Modale d'édition/création WebDAV
	let isModalOpen = $state(false);
	let modalMode = $state<'create' | 'edit'>('create');
	let editingConfig = $state<BackupConfigItem | null>(null);

	// Polling persistant de l'état des sauvegardes et restaurations
	let pollInterval: ReturnType<typeof setInterval> | null = null;

	function checkAndStartPolling() {
		const isAnyBackupRunning = configs.some((c) => c.lastRunStatus === 'running');
		const isRestoreRunning = restoreStatus?.status === 'running' || isRestoring;

		if (isAnyBackupRunning || isRestoreRunning) {
			if (!pollInterval) {
				pollInterval = setInterval(async () => {
					try {
						const res = await fetch('/api/admin/backups/status');
						if (res.ok) {
							const statusData = await res.json();
							if (statusData.configs) {
								for (const update of statusData.configs) {
									const found = configs.find((c) => c.id === update.id);
									if (found) {
										found.lastRunStatus = update.lastRunStatus;
										found.lastRunAt = update.lastRunAt;
										found.lastRunError = update.lastRunError;
									}
								}
							}
							if (statusData.restore) {
								restoreStatus = statusData.restore;
								if (statusData.restore.status === 'success') {
									importFeedback = {
										success: true,
										message:
											'Restauration terminée avec succès ! Redirection vers la page de connexion...'
									};
									isRestoring = false;
									setTimeout(() => {
										window.location.href = '/login';
									}, 1500);
								} else if (statusData.restore.status === 'error') {
									if (statusData.restore.error) {
										importFeedback = {
											success: false,
											message: `Erreur lors de la restauration : ${statusData.restore.error}`
										};
									}
									isRestoring = false;
								}
							}

							const stillRunningBackup = configs.some((c) => c.lastRunStatus === 'running');
							const stillRunningRestore = restoreStatus?.status === 'running' || isRestoring;
							if (!stillRunningBackup && !stillRunningRestore && pollInterval) {
								clearInterval(pollInterval);
								pollInterval = null;
							}
						}
					} catch (err) {
						console.warn('Erreur polling statut backup:', err);
					}
				}, 2000);
			}
		} else if (pollInterval) {
			clearInterval(pollInterval);
			pollInterval = null;
		}
	}

	$effect(() => {
		checkAndStartPolling();
		return () => {
			if (pollInterval) {
				clearInterval(pollInterval);
				pollInterval = null;
			}
		};
	});

	$effect(() => {
		if (form?.action === 'testConnection' && form.message) {
			testFeedback = {
				configId: String(form.configId || ''),
				success: Boolean(form.success),
				message: form.message
			};
		}
		if (form?.action === 'saveConfig' && form.success) {
			isModalOpen = false;
		}
	});

	function openCreateModal() {
		modalMode = 'create';
		editingConfig = null;
		isModalOpen = true;
	}

	function openEditModal(cfg: BackupConfigItem) {
		modalMode = 'edit';
		editingConfig = cfg;
		isModalOpen = true;
	}

	function handleTriggerBackup(configId: string) {
		const found = configs.find((c) => c.id === configId);
		if (found) {
			found.lastRunStatus = 'running';
		}
		checkAndStartPolling();
	}
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Sauvegardes et restauration</h1>
			<p class="page-desc">
				Exportez vos données, restaurez depuis une sauvegarde, ou gérez vos destinations
				automatiques chiffrées.
			</p>
		</div>
	</header>

	{#if form?.message && form?.action !== 'testConnection'}
		<div class="alert {form.success ? 'alert-success' : 'alert-error'}">
			<span>{form.message}</span>
		</div>
	{/if}

	<!-- MÉTRIQUES VOLUME -->
	<div class="metrics-grid">
		<div class="metric-card">
			<span class="metric-label">Base de données PostgreSQL</span>
			<div class="metric-value">{formatBytes(data.dbSizeBytes)}</div>
			<span class="metric-desc">Tables, relations et métadonnées</span>
		</div>

		<div class="metric-card">
			<span class="metric-label">Volume des médias</span>
			<div class="metric-value">{formatBytes(data.serverStorage.totalAppBytes ?? 0)}</div>
			<span class="metric-desc">
				{data.serverStorage.uploadsCount ?? 0} fichiers • {formatBytes(
					data.serverStorage.freeDiskBytes ?? 0
				)} libres
			</span>
		</div>

		<div class="metric-card">
			<span class="metric-label">Destinations configurées</span>
			<div class="metric-value">{data.configs.length}</div>
			<span class="metric-desc">
				{data.configs.filter((c) => c.enabled).length} actives pour synchronisation automatique
			</span>
		</div>
	</div>

	<BackupKeyCard masterKey={data.masterKey} />

	<BackupExportCard />

	<BackupWebdavSection
		{configs}
		{testFeedback}
		onCreate={openCreateModal}
		onEdit={openEditModal}
		onTriggerBackup={handleTriggerBackup}
		onClearTestFeedback={() => (testFeedback = null)}
	/>

	<BackupImportCard
		masterKey={data.masterKey}
		{restoreStatus}
		bind:isRestoring
		bind:importFeedback
		onRestoreStart={() => {
			if (restoreStatus) restoreStatus.status = 'running';
			checkAndStartPolling();
		}}
		onRestoreSuccess={() => {
			importFeedback = {
				success: true,
				message: 'Restauration terminée avec succès ! Redirection vers la page de connexion...'
			};
			if (restoreStatus) restoreStatus.status = 'success';
			setTimeout(() => {
				window.location.href = '/login';
			}, 1500);
		}}
		onRestoreError={(message) => {
			importFeedback = { success: false, message };
			if (restoreStatus) restoreStatus.status = 'error';
		}}
	/>
</div>

<BackupWebdavModal
	open={isModalOpen}
	mode={modalMode}
	config={editingConfig}
	onClose={() => (isModalOpen = false)}
/>

<style>
	.admin-page {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	.page-header {
		border-bottom: 1px solid #e2e8f0;
		padding-bottom: 16px;
	}

	.page-title {
		margin: 0 0 6px 0;
		font-size: 1.5rem;
		font-weight: 700;
		color: #0f172a;
		letter-spacing: -0.02em;
	}

	.page-desc {
		margin: 0;
		color: #64748b;
		font-size: 0.95rem;
	}

	.alert {
		padding: 12px 16px;
		border-radius: 8px;
		font-size: 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.alert-success {
		background: #f0fdf4;
		border: 1px solid #bbf7d0;
		color: #166534;
	}

	.alert-error {
		background: #fef2f2;
		border: 1px solid #fecaca;
		color: #991b1b;
	}

	.metrics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 16px;
	}

	.metric-card {
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.metric-label {
		font-size: 0.8rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #64748b;
	}

	.metric-value {
		font-size: 1.7rem;
		font-weight: 700;
		color: #0f172a;
		letter-spacing: -0.02em;
	}

	.metric-desc {
		font-size: 0.82rem;
		color: #94a3b8;
	}
</style>
