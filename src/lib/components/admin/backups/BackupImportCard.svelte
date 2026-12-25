<script lang="ts">
	/**
	 * @component BackupImportCard
	 * @domain admin/backups
	 * @description Carte d'importation (glisser-déposer ou sélection dossier/archive), inspection et restauration intégrale.
	 */

	import { formatBytes } from '#lib/utils/format.ts';
	import { t } from '#lib/i18n/index.ts';
	import { formatBackupDate, type BackupInspectResult, type RestoreStatusState } from './types';

	interface Props {
		masterKey: string;
		restoreStatus: RestoreStatusState | null;
		isRestoring: boolean;
		importFeedback: { success: boolean; message: string } | null;
		onRestoreStart: () => void;
		onRestoreSuccess: () => void;
		onRestoreError: (message: string) => void;
	}

	let {
		masterKey,
		restoreStatus,
		isRestoring = $bindable(false),
		importFeedback = $bindable(null),
		onRestoreStart,
		onRestoreSuccess,
		onRestoreError
	}: Props = $props();

	let folderInputRef = $state<HTMLInputElement | null>(null);
	let fileInputRef = $state<HTMLInputElement | null>(null);
	let selectedFiles = $state<File[]>([]);
	let importDecryptionKey = $state('');
	let isInspecting = $state(false);
	let isPickerMenuOpen = $state(false);
	let isDraggingOver = $state(false);
	let inspectResult = $state<BackupInspectResult | null>(null);

	// Réinitialise l'état local si la restauration réussit via le polling parent
	$effect(() => {
		if (restoreStatus?.status === 'success') {
			inspectResult = null;
			selectedFiles = [];
		}
	});

	function handleFilesChange(e: Event) {
		const target = e.target as HTMLInputElement;
		if (target.files && target.files.length > 0) {
			selectedFiles = Array.from(target.files);
			inspectResult = null;
			importFeedback = null;
		}
	}

	async function scanEntry(entry: FileSystemEntry, outFiles: File[]) {
		if (entry.isFile) {
			const fileEntry = entry as FileSystemFileEntry;
			const file = await new Promise<File>((resolveCb, rejectCb) =>
				fileEntry.file(resolveCb, rejectCb)
			);
			outFiles.push(file);
		} else if (entry.isDirectory) {
			const dirEntry = entry as FileSystemDirectoryEntry;
			const dirReader = dirEntry.createReader();
			const entries = await new Promise<FileSystemEntry[]>((resolveCb, rejectCb) =>
				dirReader.readEntries(resolveCb, rejectCb)
			);
			for (const child of entries) {
				await scanEntry(child, outFiles);
			}
		}
	}

	async function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDraggingOver = false;
		if (restoreStatus?.status === 'running') return;

		const items = e.dataTransfer?.items;
		if (!items || items.length === 0) return;

		const collected: File[] = [];
		for (let i = 0; i < items.length; i++) {
			const entry = items[i].webkitGetAsEntry();
			if (entry) {
				await scanEntry(entry, collected);
			} else {
				const file = items[i].getAsFile();
				if (file) collected.push(file);
			}
		}

		if (collected.length > 0) {
			selectedFiles = collected;
			inspectResult = null;
			importFeedback = null;
		}
	}

	async function inspectSelectedArchive() {
		if (selectedFiles.length === 0) return;
		isInspecting = true;
		importFeedback = null;
		inspectResult = null;

		try {
			const fd = new FormData();
			fd.append('action', 'inspect');
			fd.append('decryptionKey', importDecryptionKey.trim());
			for (const f of selectedFiles) {
				fd.append('files', f, f.name);
			}

			const res = await fetch('/api/admin/backups/import', {
				method: 'POST',
				body: fd
			});

			const json = await res.json();
			if (!res.ok || !json.success) {
				importFeedback = {
					success: false,
					message: json.message || t('admin.backups.import.inspectError')
				};
			} else {
				inspectResult = json;
			}
		} catch (err) {
			importFeedback = {
				success: false,
				message: t('admin.backups.import.networkError', {
					error: err instanceof Error ? err.message : String(err)
				})
			};
		} finally {
			isInspecting = false;
		}
	}

	async function triggerRestore() {
		if (!inspectResult) return;
		if (!confirm(t('admin.backups.import.restoreConfirm'))) {
			return;
		}

		isRestoring = true;
		onRestoreStart();
		importFeedback = null;

		try {
			const fd = new FormData();
			fd.append('action', 'restore');
			fd.append('inspectToken', inspectResult.inspectToken);

			const res = await fetch('/api/admin/backups/import', {
				method: 'POST',
				body: fd
			});

			const json = await res.json();
			if (!res.ok || !json.success) {
				onRestoreError(json.message || t('admin.backups.import.restoreErrorDefault'));
			} else {
				inspectResult = null;
				selectedFiles = [];
				onRestoreSuccess();
			}
		} catch (err) {
			onRestoreError(
				t('admin.backups.import.restoreErrorDetail', {
					error: err instanceof Error ? err.message : String(err)
				})
			);
		} finally {
			isRestoring = false;
		}
	}
</script>

<div class="card import-card">
	<div class="card-header">
		<div>
			<h2>{t('admin.backups.import.title')}</h2>
			<p>
				{t('admin.backups.import.desc')}
			</p>
		</div>
	</div>

	{#if restoreStatus?.status === 'running'}
		<div class="alert alert-info">
			<span>
				{t('admin.backups.import.runningBanner')}
			</span>
		</div>
	{/if}

	{#if importFeedback}
		<div class="alert {importFeedback.success ? 'alert-success' : 'alert-error'}">
			<span>{importFeedback.message}</span>
		</div>
	{/if}

	<div
		class="import-picker-zone {isDraggingOver ? 'is-dragging-over' : ''}"
		ondragover={(e) => {
			e.preventDefault();
			isDraggingOver = true;
		}}
		ondragleave={() => (isDraggingOver = false)}
		ondrop={handleDrop}
		role="region"
		aria-label={t('admin.backups.import.dropAriaLabel')}
	>
		<!-- Inputs masqués -->
		<input
			type="file"
			bind:this={folderInputRef}
			onchange={handleFilesChange}
			style="display: none;"
			webkitdirectory={true}
			multiple
			disabled={restoreStatus?.status === 'running'}
		/>
		<input
			type="file"
			bind:this={fileInputRef}
			onchange={handleFilesChange}
			style="display: none;"
			multiple
			accept=".tar.gz,.enc,.part*"
			disabled={restoreStatus?.status === 'running'}
		/>

		<div class="picker-single-wrapper">
			<div class="dropdown-anchor">
				<button
					type="button"
					class="btn btn-primary btn-large"
					onclick={() => (isPickerMenuOpen = !isPickerMenuOpen)}
					disabled={restoreStatus?.status === 'running'}
				>
					{t('admin.backups.import.selectButton')}
				</button>

				{#if isPickerMenuOpen}
					<div class="picker-dropdown-menu">
						<button
							type="button"
							class="picker-menu-item"
							onclick={() => {
								isPickerMenuOpen = false;
								folderInputRef?.click();
							}}
						>
							{t('admin.backups.import.selectFolder')}
						</button>
						<button
							type="button"
							class="picker-menu-item"
							onclick={() => {
								isPickerMenuOpen = false;
								fileInputRef?.click();
							}}
						>
							{t('admin.backups.import.selectArchive')}
						</button>
					</div>
				{/if}
			</div>
			<span class="picker-drop-hint">
				{t('admin.backups.import.dropHint')}
			</span>
		</div>

		{#if selectedFiles.length > 0}
			<div class="selected-files-summary">
				<strong>{t('admin.backups.import.selectedFiles', { count: selectedFiles.length })}</strong>
				<ul class="parts-list">
					{#each selectedFiles as f (f.name)}
						<li><code>{f.name}</code> ({formatBytes(f.size)})</li>
					{/each}
				</ul>
			</div>

			<div class="import-form-row">
				<div class="form-group flex-1">
					<label for="import_key">{t('admin.backups.import.keyLabel')}</label>
					<div class="input-with-button">
						<input
							type="password"
							id="import_key"
							placeholder={t('admin.backups.import.keyPlaceholder')}
							bind:value={importDecryptionKey}
							class="input"
							disabled={restoreStatus?.status === 'running'}
						/>
						<button
							type="button"
							class="btn btn-secondary btn-sm"
							onclick={() => (importDecryptionKey = masterKey)}
							disabled={restoreStatus?.status === 'running'}
						>
							{t('admin.backups.import.insertMasterKey')}
						</button>
					</div>
				</div>

				<button
					type="button"
					class="btn btn-primary self-end"
					onclick={inspectSelectedArchive}
					disabled={isInspecting || restoreStatus?.status === 'running'}
				>
					{isInspecting
						? t('admin.backups.import.inspecting')
						: t('admin.backups.import.inspectButton')}
				</button>
			</div>
		{/if}
	</div>

	<!-- APERÇU ET CONFIRMATION DE RESTAURATION -->
	{#if inspectResult}
		<div class="inspect-box">
			<div class="inspect-header">
				<h3>{t('admin.backups.import.previewTitle')}</h3>
				<span class="badge badge-success">{t('admin.backups.import.validatedBadge')}</span>
			</div>

			<div class="inspect-grid">
				<div>
					<span class="inspect-label">{t('admin.backups.import.createdAtLabel')}</span>
					<strong>{formatBackupDate(inspectResult.manifest.createdAt)}</strong>
				</div>
				<div>
					<span class="inspect-label">{t('admin.backups.import.originLabel')}</span>
					<strong>
						{inspectResult.manifest.instance?.url || t('admin.backups.import.originUnknown')}
					</strong>
				</div>
				<div>
					<span class="inspect-label">{t('admin.backups.import.dbLabel')}</span>
					<strong>{formatBytes(inspectResult.manifest.stats.databaseSizeBytes)}</strong>
				</div>
				<div>
					<span class="inspect-label">{t('admin.backups.import.mediaLabel')}</span>
					<strong>
						{t('admin.backups.import.mediaValue', {
							count: inspectResult.manifest.stats.uploadsCount,
							size: formatBytes(inspectResult.manifest.stats.uploadsSizeBytes)
						})}
					</strong>
				</div>
			</div>

			<div class="restore-mode-card">
				<div class="mode-badge-title">
					<span class="badge badge-danger">{t('admin.backups.import.irreversibleBadge')}</span>
					<strong>{t('admin.backups.import.restoreModeTitle')}</strong>
				</div>
				<p class="mode-desc">
					{t('admin.backups.import.restoreModeDesc')}
				</p>
			</div>

			<div class="restore-actions">
				<button
					type="button"
					class="btn btn-danger-solid"
					onclick={triggerRestore}
					disabled={isRestoring || restoreStatus?.status === 'running'}
				>
					{isRestoring || restoreStatus?.status === 'running'
						? t('admin.backups.import.restoring')
						: t('admin.backups.import.launchRestore')}
				</button>
				<button
					type="button"
					class="btn btn-secondary"
					onclick={() => (inspectResult = null)}
					disabled={isRestoring || restoreStatus?.status === 'running'}
				>
					{t('admin.backups.import.cancel')}
				</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.card {
		padding: 24px;
		gap: 20px;
	}

	.alert {
		padding: 12px 16px;
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.alert-success {
		background: var(--success-soft);
		border: 1px solid var(--success-border);
		color: var(--success-text);
	}

	.alert-error {
		background: var(--danger-soft);
		border: 1px solid var(--danger-border);
		color: var(--danger-text);
	}

	.alert-info {
		background: var(--info-soft);
		border: 1px solid var(--info-border);
		color: var(--accent-text);
	}

	.import-picker-zone {
		display: flex;
		flex-direction: column;
		gap: 16px;
		background: var(--bg-page);
		border: 2px dashed var(--border-strong);
		border-radius: var(--radius-md);
		padding: 24px;
		transition: all 0.2s ease;
	}

	.import-picker-zone.is-dragging-over {
		border-color: var(--accent-hover);
		background: var(--accent-soft);
	}

	.picker-single-wrapper {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
	}

	.dropdown-anchor {
		position: relative;
		display: inline-block;
	}

	.picker-dropdown-menu {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 50;
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-md) 0 4px 6px -4px rgba(0, 0, 0, 0.1);
		min-width: 260px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.picker-menu-item {
		background: transparent;
		border: none;
		padding: 10px 16px;
		text-align: left;
		font-family: inherit;
		font-size: 0.88rem;
		color: var(--text-heading);
		cursor: pointer;
		transition: background 0.15s ease;
		display: block;
		width: 100%;
	}

	.picker-menu-item:hover {
		background: var(--bg-subtle);
		color: var(--text-primary);
	}

	.picker-drop-hint {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.selected-files-summary {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.parts-list {
		margin: 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 0.82rem;
		color: var(--text-secondary);
		max-height: 120px;
		overflow-y: auto;
	}

	.import-form-row {
		display: flex;
		align-items: flex-end;
		gap: 16px;
		flex-wrap: wrap;
	}

	.form-group {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.flex-1 {
		flex: 1;
		min-width: 260px;
	}

	.form-group label {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.input {
		font-family: inherit;
		font-size: 0.875rem;
		padding: 9px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg-surface);
		color: var(--text-primary);
		flex: 1;
	}

	.input:focus {
		outline: none;
		border-color: var(--bg-inverted);
		box-shadow: var(--shadow-focus);
	}

	.input-with-button {
		display: flex;
		gap: 8px;
	}

	.self-end {
		align-self: flex-end;
	}

	.inspect-box {
		background: var(--success-soft);
		border: 1px solid var(--success-border);
		border-radius: var(--radius-md);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.inspect-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.inspect-header h3 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--success-text);
	}

	.inspect-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 12px;
		background: var(--bg-surface);
		border: 1px solid #dcfce7;
		border-radius: var(--radius-sm);
		padding: 14px;
	}

	.inspect-label {
		display: block;
		font-size: 0.78rem;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.restore-mode-card {
		background: var(--bg-surface);
		border: 1px solid var(--danger-border);
		border-left: 4px solid var(--danger);
		border-radius: var(--radius-sm);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.mode-badge-title {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--danger-text);
		font-size: 0.95rem;
	}

	.mode-desc {
		margin: 0;
		font-size: 0.85rem;
		color: #7f1d1d;
		line-height: 1.45;
	}

	.restore-actions {
		display: flex;
		align-items: center;
		gap: 12px;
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

	.badge-danger {
		background: var(--danger-soft);
		color: var(--danger-text);
	}

	.btn-danger-solid {
		background: var(--danger-hover);
		color: var(--bg-surface);
		border: 1px solid var(--danger-hover);
	}

	.btn-danger-solid:hover:not(:disabled) {
		background: var(--danger-hover);
	}
</style>
