<script lang="ts">
	/**
	 * @component BackupImportCard
	 * @domain admin/backups
	 * @description Carte d'importation (glisser-déposer ou sélection dossier/archive), inspection et restauration intégrale.
	 */

	import { formatBytes } from '$lib/utils/format';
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
					message: json.message || 'Erreur lors de l’analyse de l’archive.'
				};
			} else {
				inspectResult = json;
			}
		} catch (err) {
			importFeedback = {
				success: false,
				message: `Erreur réseau lors de l'envoi : ${err instanceof Error ? err.message : String(err)}`
			};
		} finally {
			isInspecting = false;
		}
	}

	async function triggerRestore() {
		if (!inspectResult) return;
		if (
			!confirm(
				'ATTENTION : Restauration intégrale depuis l’image.\n\nLe serveur actuel sera entièrement réinitialisé pour correspondre exactement à cette sauvegarde (les publications, commentaires et médias créés ultérieurement seront effacés).\n\nAprès la restauration, vous serez redirigé vers l’écran de connexion.\n\nConfirmer la réinitialisation et restauration ?'
			)
		) {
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
				onRestoreError(json.message || 'Erreur lors de la restauration.');
			} else {
				inspectResult = null;
				selectedFiles = [];
				onRestoreSuccess();
			}
		} catch (err) {
			onRestoreError(
				`Erreur lors de la restauration : ${err instanceof Error ? err.message : String(err)}`
			);
		} finally {
			isRestoring = false;
		}
	}
</script>

<div class="card import-card">
	<div class="card-header">
		<div>
			<h2>Importer et restaurer une sauvegarde</h2>
			<p>
				Restauration intégrale du système à partir d'une image antérieure (dossier de fragments ou
				archive unique).
			</p>
		</div>
	</div>

	{#if restoreStatus?.status === 'running'}
		<div class="alert alert-info">
			<span>
				Traitement en cours : Restauration de l'instance en progression... Veuillez patienter sans
				éteindre le serveur.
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
		aria-label="Zone de dépôt ou sélection de sauvegarde"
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
					Sélectionner une sauvegarde (dossier ou archive) ▾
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
							Dossier de sauvegarde (fragments .part*)
						</button>
						<button
							type="button"
							class="picker-menu-item"
							onclick={() => {
								isPickerMenuOpen = false;
								fileInputRef?.click();
							}}
						>
							Fichier archive (.tar.gz / .enc)
						</button>
					</div>
				{/if}
			</div>
			<span class="picker-drop-hint">
				Ou glissez-déposez directement vos fichiers ou dossier dans cet encadré
			</span>
		</div>

		{#if selectedFiles.length > 0}
			<div class="selected-files-summary">
				<strong>{selectedFiles.length} fichier(s) sélectionné(s) :</strong>
				<ul class="parts-list">
					{#each selectedFiles as f (f.name)}
						<li><code>{f.name}</code> ({formatBytes(f.size)})</li>
					{/each}
				</ul>
			</div>

			<div class="import-form-row">
				<div class="form-group flex-1">
					<label for="import_key">Clé de déchiffrement (si l'archive est chiffrée .enc)</label>
					<div class="input-with-button">
						<input
							type="password"
							id="import_key"
							placeholder="Laisser vide pour utiliser la clé maîtresse actuelle"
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
							Insérer clé maîtresse
						</button>
					</div>
				</div>

				<button
					type="button"
					class="btn btn-primary self-end"
					onclick={inspectSelectedArchive}
					disabled={isInspecting || restoreStatus?.status === 'running'}
				>
					{isInspecting ? 'Traitement en cours...' : 'Analyser et préparer la restauration'}
				</button>
			</div>
		{/if}
	</div>

	<!-- APERÇU ET CONFIRMATION DE RESTAURATION -->
	{#if inspectResult}
		<div class="inspect-box">
			<div class="inspect-header">
				<h3>Aperçu de la sauvegarde prête à restaurer</h3>
				<span class="badge badge-success">Archive validée</span>
			</div>

			<div class="inspect-grid">
				<div>
					<span class="inspect-label">Date de création :</span>
					<strong>{formatBackupDate(inspectResult.manifest.createdAt)}</strong>
				</div>
				<div>
					<span class="inspect-label">Instance d'origine :</span>
					<strong>{inspectResult.manifest.instance?.url || 'Inconnue'}</strong>
				</div>
				<div>
					<span class="inspect-label">Base de données :</span>
					<strong>{formatBytes(inspectResult.manifest.stats.databaseSizeBytes)}</strong>
				</div>
				<div>
					<span class="inspect-label">Médias :</span>
					<strong>
						{inspectResult.manifest.stats.uploadsCount} fichiers ({formatBytes(
							inspectResult.manifest.stats.uploadsSizeBytes
						)})
					</strong>
				</div>
			</div>

			<div class="restore-mode-card">
				<div class="mode-badge-title">
					<span class="badge badge-danger">Opération irréversible</span>
					<strong>Option unique : Restauration intégrale depuis l'image</strong>
				</div>
				<p class="mode-desc">
					Le serveur actuel sera réinitialisé pour correspondre fidèlement à l'état de l'image
					(schéma, publications, commentaires et médias). Les éléments créés après cette sauvegarde
					seront supprimés. Après restauration, vous serez automatiquement redirigé vers l'écran de
					connexion.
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
						? 'Traitement en cours...'
						: 'Lancer la restauration intégrale'}
				</button>
				<button
					type="button"
					class="btn btn-secondary"
					onclick={() => (inspectResult = null)}
					disabled={isRestoring || restoreStatus?.status === 'running'}
				>
					Annuler
				</button>
			</div>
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

	.alert-info {
		background: #eff6ff;
		border: 1px solid #bfdbfe;
		color: #1e40af;
	}

	.import-picker-zone {
		display: flex;
		flex-direction: column;
		gap: 16px;
		background: #f8fafc;
		border: 2px dashed #cbd5e1;
		border-radius: 8px;
		padding: 24px;
		transition: all 0.2s ease;
	}

	.import-picker-zone.is-dragging-over {
		border-color: #0284c7;
		background: #f0f9ff;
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
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		box-shadow:
			0 10px 15px -3px rgba(0, 0, 0, 0.1),
			0 4px 6px -4px rgba(0, 0, 0, 0.1);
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
		color: #1e293b;
		cursor: pointer;
		transition: background 0.15s ease;
		display: block;
		width: 100%;
	}

	.picker-menu-item:hover {
		background: #f1f5f9;
		color: #0f172a;
	}

	.picker-drop-hint {
		font-size: 0.82rem;
		color: #64748b;
	}

	.selected-files-summary {
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 6px;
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
		color: #475569;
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
		color: #334155;
	}

	.input {
		font-family: inherit;
		font-size: 0.875rem;
		padding: 9px 12px;
		border: 1px solid #cbd5e1;
		border-radius: 6px;
		background: #ffffff;
		color: #0f172a;
		flex: 1;
	}

	.input:focus {
		outline: none;
		border-color: #0f172a;
		box-shadow: 0 0 0 1px #0f172a;
	}

	.input-with-button {
		display: flex;
		gap: 8px;
	}

	.self-end {
		align-self: flex-end;
	}

	.inspect-box {
		background: #f0fdf4;
		border: 1px solid #bbf7d0;
		border-radius: 8px;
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
		color: #166534;
	}

	.inspect-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 12px;
		background: #ffffff;
		border: 1px solid #dcfce7;
		border-radius: 6px;
		padding: 14px;
	}

	.inspect-label {
		display: block;
		font-size: 0.78rem;
		color: #64748b;
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.restore-mode-card {
		background: #fff;
		border: 1px solid #fecaca;
		border-left: 4px solid #ef4444;
		border-radius: 6px;
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.mode-badge-title {
		display: flex;
		align-items: center;
		gap: 10px;
		color: #991b1b;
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
		border-radius: 9999px;
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.badge-success {
		background: #dcfce7;
		color: #166534;
	}

	.badge-danger {
		background: #fee2e2;
		color: #991b1b;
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

	.btn-large {
		padding: 12px 24px;
		font-size: 0.95rem;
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

	.btn-danger-solid {
		background: #dc2626;
		color: #ffffff;
		border: 1px solid #dc2626;
	}

	.btn-danger-solid:hover:not(:disabled) {
		background: #b91c1c;
	}

	.btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
