<!--
  @component AccountArchiveCard
  @domain settings/instance
  @description Export et import d'archive portable (.tar.gz) du compte utilisateur (fonctionne même sans fédération ou avec des instances bannies).
  @responsibilities
    - Déclencher le téléchargement de l'archive complète du compte (profil, posts, stories archivées, packs créés, médias, abonnements)
    - Permettre l'import d'une archive `.tar.gz` avec choix des catégories et affichage d'un rapport détaillé
-->
<script lang="ts">
	import SettingsCard from '$lib/components/settings/ui/SettingsCard.svelte';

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

	let selectedFile = $state<File | null>(null);
	let importProfile = $state(true);
	let importPosts = $state(true);
	let importStories = $state(true);
	let importPacks = $state(true);
	let importFollowing = $state(true);
	let isImporting = $state(false);
	let importError = $state('');
	let importReport = $state<ImportReport | null>(null);

	async function handleExport() {
		isExporting = true;
		exportError = '';
		try {
			const res = await fetch('/api/account/export');
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.error || "Erreur lors de l'export.");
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
			exportError = err instanceof Error ? err.message : "Erreur lors de l'export.";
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
				throw new Error(data.error || "Erreur lors de l'import de l'archive.");
			}
			importReport = data.report;
			selectedFile = null;
		} catch (err) {
			importError = err instanceof Error ? err.message : "Erreur lors de l'import.";
		} finally {
			isImporting = false;
		}
	}
</script>

<SettingsCard title="Portabilité des données (Archive .tar.gz)">
	<p class="card-hint">
		Vous pouvez à tout moment exporter l'ensemble de vos données (profil, publications, stories
		archivées, packs créés, médias et liste d'abonnements) et les importer sur n'importe quelle
		autre instance, même si la fédération est désactivée ou si une instance est bannie.
	</p>

	<div class="archive-section">
		<h4 class="sub-title">Exporter mon compte</h4>
		<button type="button" class="btn-primary" disabled={isExporting} onclick={handleExport}>
			{isExporting ? "Préparation de l'archive..." : 'Télécharger mon archive (.tar.gz)'}
		</button>
		{#if exportError}
			<p class="msg-error" role="alert">{exportError}</p>
		{/if}
	</div>

	<hr class="divider" />

	<div class="archive-section">
		<h4 class="sub-title">Importer une archive sur ce compte</h4>
		<input
			type="file"
			accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
			onchange={(e) => {
				selectedFile = e.currentTarget.files?.[0] ?? null;
				importError = '';
			}}
		/>

		<div class="options-grid">
			<label><input type="checkbox" bind:checked={importProfile} /> Profil (nom, bio, avatar)</label
			>
			<label><input type="checkbox" bind:checked={importPosts} /> Publications & médias</label>
			<label><input type="checkbox" bind:checked={importStories} /> Stories archivées</label>
			<label><input type="checkbox" bind:checked={importPacks} /> Asset Packs créés</label>
			<label
				><input type="checkbox" bind:checked={importFollowing} /> Restaurer mes abonnements</label
			>
		</div>

		<button
			type="button"
			class="btn-secondary"
			disabled={!selectedFile || isImporting}
			onclick={handleImport}
		>
			{isImporting ? 'Import en cours...' : "Importer l'archive sélectionnée"}
		</button>

		{#if importError}
			<p class="msg-error" role="alert">{importError}</p>
		{/if}

		{#if importReport}
			<div class="report-box" role="status">
				<strong
					>Import terminé depuis @{importReport.sourceUsername}@{importReport.sourceDomain}</strong
				>
				<ul>
					<li>
						Publications importées : {importReport.importedPosts} (doublons ignorés : {importReport.skippedDuplicatePosts})
					</li>
					<li>
						Stories archivées importées : {importReport.importedStories} (doublons ignorés : {importReport.skippedDuplicateStories})
					</li>
					<li>Packs importés : {importReport.importedPacks}</li>
					<li>Fichiers médias copiés : {importReport.importedMediaFiles}</li>
					<li>Abonnements restaurés : {importReport.restoredFollows}</li>
					{#if importReport.skippedBannedFollows > 0}
						<li class="warn-line">
							{importReport.skippedBannedFollows} abonnement(s) ignoré(s) car situés sur des instances
							bannies ({importReport.bannedDomainsSkipped.join(', ')}).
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

	.options-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		font-size: 0.84rem;
		color: var(--text-primary);
	}

	.options-grid label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}

	.btn-primary,
	.btn-secondary {
		padding: 8px 14px;
		border-radius: 8px;
		font-size: 0.86rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-primary {
		background: var(--accent);
		color: #ffffff;
		border: none;
	}

	.btn-secondary {
		background: var(--bg-page);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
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
		border-radius: 8px;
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
