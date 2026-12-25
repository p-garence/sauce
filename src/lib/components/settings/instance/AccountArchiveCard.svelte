<!--
  @component AccountArchiveCard
  @domain settings/instance
  @description Export et import d'archive portable (.tar.gz) du compte utilisateur (fonctionne même sans fédération ou avec des instances bannies).
  @responsibilities
    - Déclencher le téléchargement de l'archive complète du compte (profil, posts, stories archivées, packs créés, médias, abonnements)
    - Permettre l'import progressif d'une archive `.tar.gz` : sélection du fichier puis affichage des catégories et du bouton d'import
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface ImportReport {
		sourceDomain: string;
		sourceUsername: string;
		profileUpdated: boolean;
		importedPosts: number;
		skippedDuplicatePosts: number;
		importedStories: number;
		skippedDuplicateStories: number;
		importedPacks: number;
		importedMediaFiles: number;
		restoredFollows: number;
		skippedBannedFollows: number;
		bannedDomainsSkipped: string[];
		failedFollows: number;
	}

	let isExporting = $state(false);
	let exportError = $state('');

	let fileInputEl = $state<HTMLInputElement | null>(null);
	let selectedFile = $state<File | null>(null);
	let importProfile = $state(true);
	let importPosts = $state(true);
	let importStories = $state(true);
	let importPacks = $state(true);
	let importFollowing = $state(true);
	let isImporting = $state(false);
	let importError = $state('');
	let importReport = $state<ImportReport | null>(null);

	function openFilePicker() {
		fileInputEl?.click();
	}

	function clearSelectedFile() {
		selectedFile = null;
		importError = '';
		if (fileInputEl) {
			fileInputEl.value = '';
		}
	}

	async function handleExport() {
		isExporting = true;
		exportError = '';
		try {
			const res = await fetch('/api/account/export');
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.error || t('settings.instance.exportError'));
			}
			const blob = await res.blob();
			const disposition = res.headers.get('Content-Disposition') || '';
			const match = disposition.match(/filename="([^"]+)"/);
			const filename = match?.[1] || 'sauce-account-export.tar.gz';

			const objectUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = objectUrl;
			a.download = filename;
			document.body.appendChild(a);
			a.click();
			a.remove();
			URL.revokeObjectURL(objectUrl);
		} catch (err) {
			exportError = err instanceof Error ? err.message : t('settings.instance.exportError');
		} finally {
			isExporting = false;
		}
	}

	async function handleImport() {
		if (!selectedFile) return;
		isImporting = true;
		importError = '';
		importReport = null;

		try {
			const formData = new FormData();
			formData.set('archive', selectedFile);
			formData.set('importProfile', String(importProfile));
			formData.set('importPosts', String(importPosts));
			formData.set('importStories', String(importStories));
			formData.set('importPacks', String(importPacks));
			formData.set('importFollowing', String(importFollowing));

			const res = await fetch('/api/account/import', {
				method: 'POST',
				body: formData
			});
			const data = (await res.json().catch(() => ({}))) as {
				success?: boolean;
				report?: ImportReport;
				error?: string;
			};
			if (!res.ok || !data.report) {
				throw new Error(data.error || t('settings.instance.importError'));
			}
			importReport = data.report;
			clearSelectedFile();
		} catch (err) {
			importError = err instanceof Error ? err.message : t('settings.instance.importErrorGeneric');
		} finally {
			isImporting = false;
		}
	}
</script>

<SettingsCard title={t('settings.instance.archiveTitle')}>
	<p class="card-hint">
		{t('settings.instance.archiveHint')}
	</p>

	<div class="archive-section">
		<h4 class="sub-title">{t('settings.instance.exportHeading')}</h4>
		<button type="button" class="btn-primary" disabled={isExporting} onclick={handleExport}>
			{isExporting ? t('settings.instance.exporting') : t('settings.instance.exportButton')}
		</button>
		{#if exportError}
			<p class="msg-error" role="alert">{exportError}</p>
		{/if}
	</div>

	<hr class="divider" />

	<div class="archive-section">
		<h4 class="sub-title">{t('settings.instance.importHeading')}</h4>

		<input
			bind:this={fileInputEl}
			type="file"
			class="sr-file-input"
			accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
			onchange={(e) => {
				selectedFile = e.currentTarget.files?.[0] ?? null;
				importError = '';
			}}
		/>

		{#if !selectedFile}
			<button type="button" class="btn-secondary" onclick={openFilePicker}>
				{t('settings.instance.importPickButton')}
			</button>
		{:else}
			<div class="import-panel">
				<div class="selected-file-row">
					<span class="selected-file-name" title={selectedFile.name}>{selectedFile.name}</span>
					<div class="selected-file-actions">
						<button type="button" class="btn-link" onclick={openFilePicker} disabled={isImporting}>
							{t('settings.instance.importChangeFile')}
						</button>
						<button
							type="button"
							class="btn-link danger"
							onclick={clearSelectedFile}
							disabled={isImporting}
						>
							{t('settings.instance.importCancelFile')}
						</button>
					</div>
				</div>

				<div class="options-list">
					<label class={['option-card', { checked: importProfile }]}>
						<input type="checkbox" bind:checked={importProfile} />
						<span>{t('settings.instance.importOptProfile')}</span>
					</label>
					<label class={['option-card', { checked: importPosts }]}>
						<input type="checkbox" bind:checked={importPosts} />
						<span>{t('settings.instance.importOptPosts')}</span>
					</label>
					<label class={['option-card', { checked: importStories }]}>
						<input type="checkbox" bind:checked={importStories} />
						<span>{t('settings.instance.importOptStories')}</span>
					</label>
					<label class={['option-card', { checked: importPacks }]}>
						<input type="checkbox" bind:checked={importPacks} />
						<span>{t('settings.instance.importOptPacks')}</span>
					</label>
					<label class={['option-card', { checked: importFollowing }]}>
						<input type="checkbox" bind:checked={importFollowing} />
						<span>{t('settings.instance.importOptFollowing')}</span>
					</label>
				</div>

				<button type="button" class="btn-primary" disabled={isImporting} onclick={handleImport}>
					{isImporting
						? t('settings.instance.importing')
						: t('settings.instance.importSubmitButton')}
				</button>
			</div>
		{/if}

		{#if importError}
			<p class="msg-error" role="alert">{importError}</p>
		{/if}

		{#if importReport}
			<div class="report-box" role="status">
				<strong>
					{t('settings.instance.importReportTitle', {
						username: importReport.sourceUsername,
						domain: importReport.sourceDomain
					})}
				</strong>
				<ul>
					<li>
						{t('settings.instance.importReportPosts', {
							imported: importReport.importedPosts,
							skipped: importReport.skippedDuplicatePosts
						})}
					</li>
					<li>
						{t('settings.instance.importReportStories', {
							imported: importReport.importedStories,
							skipped: importReport.skippedDuplicateStories
						})}
					</li>
					<li>{t('settings.instance.importReportPacks', { count: importReport.importedPacks })}</li>
					<li>
						{t('settings.instance.importReportMedia', { count: importReport.importedMediaFiles })}
					</li>
					<li>
						{t('settings.instance.importReportFollows', { count: importReport.restoredFollows })}
					</li>
					{#if importReport.skippedBannedFollows > 0}
						<li class="warn-line">
							{t('settings.instance.importReportBanned', {
								count: importReport.skippedBannedFollows,
								domains: importReport.bannedDomainsSkipped.join(', ')
							})}
						</li>
					{/if}
				</ul>
			</div>
		{/if}
	</div>
</SettingsCard>

<style>
	.card-hint {
		margin: 0 0 14px;
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.archive-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
		align-items: flex-start;
	}

	.sub-title {
		margin: 0;
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.divider {
		border: none;
		border-top: 1px solid var(--border-default);
		margin: 16px 0;
	}

	.sr-file-input {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.import-panel {
		width: 100%;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 12px;
		align-items: flex-start;
		padding: 14px;
		border-radius: 10px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
	}

	.selected-file-row {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.selected-file-name {
		font-size: 0.84rem;
		font-weight: 600;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		color: var(--text-primary);
		word-break: break-all;
	}

	.selected-file-actions {
		display: inline-flex;
		gap: 10px;
	}

	.btn-link {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--accent-text);
		cursor: pointer;
	}

	.btn-link.danger {
		color: var(--danger-text);
	}

	.options-list {
		width: 100%;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 8px;
	}

	.option-card {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		font-size: 0.84rem;
		color: var(--text-primary);
		cursor: pointer;
		transition: border-color 0.15s ease;
	}

	.option-card.checked {
		border-color: var(--accent);
	}

	.option-card input {
		accent-color: var(--accent);
		margin: 0;
	}

	button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.msg-error {
		margin: 0;
		font-size: 0.84rem;
		color: var(--danger-text);
	}

	.report-box {
		width: 100%;
		box-sizing: border-box;
		padding: 12px 14px;
		border-radius: var(--radius-md);
		background: var(--bg-page);
		border: 1px solid var(--border-strong);
		font-size: 0.84rem;
	}

	.report-box ul {
		margin: 8px 0 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.warn-line {
		color: var(--danger-text);
		font-weight: 600;
	}
</style>
