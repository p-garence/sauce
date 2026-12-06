<!--
  @component AdminUpdatesPage
  @domain admin
  @description Page d'administration permettant de vérifier la disponibilité d'une mise à jour sur le registre Docker et de mettre à jour l'instance en un clic.
  @responsibilities
    - Afficher la version actuelle de l'instance et l'état de la configuration Docker / Watchtower
    - Vérifier les nouvelles versions publiées sur le serveur configuré dans UPDATE_SERVER_URL
    - Permettre de déclencher une sauvegarde WebDAV préalable puis la mise à jour du conteneur avec suivi de redémarrage
-->
<script lang="ts">
	import { untrack, onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	let isChecking = $state(false);
	let isApplying = $state(false);
	let isPollingRestart = $state(false);
	let pollStatusText = $state('');
	let pollCompletedMessage = $state('');
	let runBackupFirst = $state(untrack(() => data.activeBackupCount > 0));
	let pollInterval: ReturnType<typeof setInterval> | null = null;

	let checkState = $derived(form?.updateCheck ?? data.updateCheck);
	let currentVersion = $derived(checkState.current.version);
	let latestVersion = $derived(checkState.latest?.version ?? null);
	let hasUpdate = $derived(checkState.hasUpdate);
	let canTriggerUpdate = $derived(
		data.configStatus.hasUpdateServerUrl && data.configStatus.hasUpdateToken
	);

	function formatIsoDate(iso: string | null | undefined): string {
		if (!iso) return 'Non renseignée';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleString('fr-FR', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function stopPolling() {
		if (pollInterval) {
			clearInterval(pollInterval);
			pollInterval = null;
		}
	}

	function startRestartPolling(targetVer: string | null, initialVer: string) {
		stopPolling();
		isPollingRestart = true;
		pollCompletedMessage = '';
		pollStatusText =
			'Téléchargement de la nouvelle image Docker et redémarrage du conteneur en cours...';

		let attempts = 0;
		let sawContainerDown = false;

		pollInterval = setInterval(async () => {
			attempts += 1;
			try {
				const res = await fetch(resolve('/api/version'), {
					cache: 'no-store'
				});
				if (!res.ok) {
					sawContainerDown = true;
					pollStatusText = 'Redémarrage du serveur en cours, veuillez patienter...';
					return;
				}
				const info = (await res.json()) as { version?: string };
				const reportedVersion = info?.version || '';

				if (
					(targetVer && reportedVersion === targetVer && reportedVersion !== initialVer) ||
					(sawContainerDown && reportedVersion)
				) {
					stopPolling();
					isPollingRestart = false;
					pollCompletedMessage = `Instance mise à jour et opérationnelle (version v${reportedVersion}).`;
					await invalidateAll();
					return;
				}

				if (attempts >= 20) {
					stopPolling();
					isPollingRestart = false;
					pollCompletedMessage = `Le conteneur répond (version actuelle : v${reportedVersion}).`;
					await invalidateAll();
				}
			} catch {
				sawContainerDown = true;
				pollStatusText = 'Conteneur en cours de redémarrage, reconnexion automatique...';
			}
		}, 3000);
	}

	onDestroy(() => {
		stopPolling();
	});
</script>

<div class="updates-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Mises à jour de l'instance</h1>
			<p class="page-desc">
				Vérifiez la disponibilité des nouvelles versions sur le registre Docker et mettez à jour
				votre instance sans compilation locale.
			</p>
		</div>
	</header>

	{#if form?.message && !isPollingRestart}
		<div class="feedback-banner" class:error={!form.success} class:success={form.success}>
			{form.message}
		</div>
	{/if}

	{#if pollCompletedMessage}
		<div class="feedback-banner success">
			{pollCompletedMessage}
		</div>
	{/if}

	<!-- 1. ÉTAT DE LA VERSION ET DE LA CONFIGURATION -->
	<div class="cards-grid">
		<section class="card">
			<div class="card-header-row">
				<h2 class="card-title">Version installée</h2>
				<span class="version-badge current">v{currentVersion}</span>
			</div>

			<dl class="info-list">
				<div class="info-row">
					<dt>Date de publication</dt>
					<dd>{formatIsoDate(checkState.current.publishedAt)}</dd>
				</div>
				<div class="info-row">
					<dt>Image Docker configurée</dt>
					<dd class="mono">{data.configStatus.dockerImage || 'Non définie (DOCKER_IMAGE)'}</dd>
				</div>
				{#if checkState.current.changelog}
					<div class="info-row column">
						<dt>Notes de la version actuelle</dt>
						<dd class="changelog-box">{checkState.current.changelog}</dd>
					</div>
				{/if}
			</dl>
		</section>

		<section class="card">
			<div class="card-header-row">
				<h2 class="card-title">Configuration du service</h2>
				{#if data.configStatus.isManagedHosting}
					<span class="status-pill ok">Hébergement géré</span>
				{:else}
					<span class="status-pill" class:ok={canTriggerUpdate} class:warn={!canTriggerUpdate}>
						{canTriggerUpdate ? 'Opérationnel' : 'Configuration incomplète'}
					</span>
				{/if}
			</div>

			{#if data.configStatus.isManagedHosting}
				<p class="card-subtitle">
					Cette instance est hébergée et maintenue par la plateforme. Les mises à jour de sécurité
					et de fonctionnalités sont appliquées automatiquement par votre hébergeur.
				</p>
			{:else}
				<dl class="info-list">
					<div class="info-row">
						<dt>Serveur de mise à jour (UPDATE_SERVER_URL)</dt>
						<dd class="mono">
							{data.configStatus.updateServerUrl || 'Non configuré dans .env'}
						</dd>
					</div>
					<div class="info-row">
						<dt>Jeton de sécurité (UPDATE_TOKEN)</dt>
						<dd>
							{#if data.configStatus.hasUpdateToken}
								<span class="text-ok">Configuré</span>
							{:else}
								<span class="text-err">Manquant dans .env</span>
							{/if}
						</dd>
					</div>
					<div class="info-row">
						<dt>Service Watchtower (UPDATER_API_URL)</dt>
						<dd class="mono">{data.configStatus.updaterApiUrl}</dd>
					</div>
				</dl>
			{/if}
		</section>
	</div>

	<!-- 2. RECHERCHE DE MISE À JOUR SUR LE REGISTRE -->
	<section class="card">
		<div class="card-header-row wrap">
			<div>
				<h2 class="card-title">État des versions sur le registre</h2>
				<p class="card-subtitle">
					Comparaison entre la version locale et la dernière release publiée sur le registre.
				</p>
			</div>

			<form
				method="POST"
				action="?/checkUpdate"
				use:enhance={() => {
					isChecking = true;
					pollCompletedMessage = '';
					return async ({ update }) => {
						await update();
						isChecking = false;
					};
				}}
			>
				<button type="submit" class="btn-secondary" disabled={isChecking || isPollingRestart}>
					{isChecking ? 'Vérification en cours...' : 'Vérifier la disponibilité'}
				</button>
			</form>
		</div>

		{#if checkState.error}
			<div class="inline-alert warning">
				<strong>Information :</strong>
				<span>{checkState.error}</span>
			</div>
		{:else if checkState.latest}
			<div class="update-comparison-box" class:has-update={hasUpdate}>
				<div class="comparison-main">
					<div class="comparison-status">
						{#if hasUpdate}
							<span class="badge-update-available">Nouvelle version disponible</span>
							<h3>Version v{checkState.latest.version} prête à être installée</h3>
						{:else}
							<span class="badge-up-to-date">Instance à jour</span>
							<h3>Vous utilisez la dernière version publiée (v{currentVersion})</h3>
						{/if}
						<span class="comparison-date">
							Publiée le {formatIsoDate(checkState.latest.publishedAt)}
						</span>
					</div>
				</div>

				{#if checkState.latest.changelog}
					<div class="release-notes">
						<span class="release-notes-label"
							>Notes de version (v{checkState.latest.version}) :</span
						>
						<p class="release-notes-content">{checkState.latest.changelog}</p>
					</div>
				{/if}

				{#if checkState.availableVersions.length > 0}
					<div class="available-tags-row">
						<span class="tags-label">Tags disponibles sur le registre :</span>
						<div class="tags-list">
							{#each checkState.availableVersions.slice(0, 8) as ver (ver)}
								<span class="tag-chip" class:active={ver === currentVersion}>v{ver}</span>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		{/if}
	</section>

	<!-- 3. DÉCLENCHEMENT DE LA MISE À JOUR -->
	<section class="card">
		<h2 class="card-title">Lancer la mise à jour</h2>
		<p class="card-subtitle">
			Le service updater téléchargera la dernière image depuis le registre, appliquera
			automatiquement les migrations de base de données et redémarrera le conteneur.
		</p>

		{#if isPollingRestart}
			<div class="polling-box" role="status" aria-live="polite">
				<div class="spinner"></div>
				<div class="polling-text">
					<strong>Mise à jour en cours d'exécution</strong>
					<p>{pollStatusText}</p>
				</div>
			</div>
		{:else}
			<form
				method="POST"
				action="?/applyUpdate"
				class="apply-form"
				use:enhance={({ cancel }) => {
					const confirmText = hasUpdate
						? `Voulez-vous lancer la mise à jour de v${currentVersion} vers v${latestVersion} ?\n\nL'instance sera brièvement redémarrée (environ 10 à 20 secondes).`
						: `Votre instance est déjà en v${currentVersion}.\n\nVoulez-vous tout de même forcer la vérification et la synchronisation de l'image Docker :latest ?`;
					if (!confirm(confirmText)) {
						cancel();
						return;
					}
					isApplying = true;
					pollCompletedMessage = '';
					const initialVer = currentVersion;
					const targetVer = latestVersion;
					return async ({ result, update }) => {
						await update();
						isApplying = false;
						if (result.type === 'success') {
							startRestartPolling(targetVer, initialVer);
						}
					};
				}}
			>
				<input type="hidden" name="runBackupFirst" value={runBackupFirst ? 'true' : 'false'} />

				<div class="backup-option-box">
					<label class="checkbox-label">
						<input
							type="checkbox"
							bind:checked={runBackupFirst}
							disabled={data.activeBackupCount === 0 || isApplying}
						/>
						<span> Exécuter une sauvegarde Cloud (WebDAV) avant d'appliquer la mise à jour </span>
					</label>

					{#if data.activeBackupCount > 0}
						<span class="backup-hint ok">
							{data.activeBackupCount} configuration(s) de sauvegarde WebDAV active(s).
						</span>
					{:else}
						<span class="backup-hint">
							Aucune sauvegarde WebDAV active.
							<a href={resolve('/admin/backups')}>Configurer une sauvegarde</a>
						</span>
					{/if}
				</div>

				<div class="actions-row">
					<button
						type="submit"
						class={hasUpdate ? 'btn-primary' : 'btn-secondary'}
						disabled={!canTriggerUpdate || isApplying}
					>
						{#if isApplying}
							Préparation de la mise à jour...
						{:else if hasUpdate}
							Mettre à jour vers v{latestVersion}
						{:else}
							Forcer la synchronisation de l'image Docker
						{/if}
					</button>

					{#if !canTriggerUpdate}
						<span class="disabled-reason">
							{#if data.configStatus.isManagedHosting}
								Les mises à jour sont déclenchées automatiquement par la plateforme d’hébergement.
							{:else}
								Veuillez renseigner UPDATE_SERVER_URL et UPDATE_TOKEN dans votre fichier .env pour
								activer la mise à jour automatique.
							{/if}
						</span>
					{/if}
				</div>
			</form>
		{/if}
	</section>
</div>

<style>
	.updates-page {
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
		font-size: 1.6rem;
		font-weight: 700;
		color: #0f172a;
		letter-spacing: -0.02em;
	}

	.page-desc {
		margin: 0;
		color: #64748b;
		font-size: 0.95rem;
	}

	.feedback-banner {
		padding: 12px 16px;
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 600;
	}

	.feedback-banner.success {
		background: #f0fdf4;
		color: #166534;
		border: 1px solid #bbf7d0;
	}

	.feedback-banner.error {
		background: #fef2f2;
		color: #991b1b;
		border: 1px solid #fecaca;
	}

	.cards-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 16px;
	}

	.card {
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
	}

	.card-header-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.card-header-row.wrap {
		flex-wrap: wrap;
	}

	.card-title {
		margin: 0;
		font-size: 1.08rem;
		font-weight: 700;
		color: #0f172a;
	}

	.card-subtitle {
		margin: 4px 0 0 0;
		font-size: 0.88rem;
		color: #64748b;
		line-height: 1.4;
	}

	.version-badge {
		font-family: monospace;
		font-size: 0.9rem;
		font-weight: 700;
		padding: 4px 10px;
		border-radius: 6px;
	}

	.version-badge.current {
		background: #eff6ff;
		color: #1d4ed8;
		border: 1px solid #bfdbfe;
	}

	.status-pill {
		font-size: 0.78rem;
		font-weight: 700;
		padding: 4px 10px;
		border-radius: 999px;
	}

	.status-pill.ok {
		background: #dcfce7;
		color: #166534;
	}

	.status-pill.warn {
		background: #fef3c7;
		color: #92400e;
	}

	.info-list {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.info-row {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		padding-bottom: 8px;
		border-bottom: 1px solid #f1f5f9;
		font-size: 0.88rem;
	}

	.info-row:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	.info-row.column {
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}

	.info-row dt {
		color: #64748b;
		font-weight: 500;
	}

	.info-row dd {
		margin: 0;
		color: #0f172a;
		font-weight: 600;
		text-align: right;
		word-break: break-all;
	}

	.info-row.column dd {
		text-align: left;
		width: 100%;
	}

	.mono {
		font-family: monospace;
		font-size: 0.83rem;
	}

	.text-ok {
		color: #16a34a;
	}

	.text-err {
		color: #dc2626;
	}

	.changelog-box {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 6px;
		padding: 8px 10px;
		font-weight: 400 !important;
		color: #334155 !important;
		font-size: 0.85rem;
		line-height: 1.4;
		box-sizing: border-box;
	}

	.inline-alert {
		padding: 12px 14px;
		border-radius: 8px;
		font-size: 0.88rem;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.inline-alert.warning {
		background: #fffbeb;
		border: 1px solid #fde68a;
		color: #92400e;
	}

	.update-comparison-box {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.update-comparison-box.has-update {
		background: #eff6ff;
		border-color: #93c5fd;
	}

	.comparison-status {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}

	.comparison-status h3 {
		margin: 0;
		font-size: 1.05rem;
		color: #0f172a;
	}

	.comparison-date {
		font-size: 0.82rem;
		color: #64748b;
	}

	.badge-update-available {
		background: #2563eb;
		color: #ffffff;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 3px 8px;
		border-radius: 4px;
	}

	.badge-up-to-date {
		background: #dcfce7;
		color: #166534;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 3px 8px;
		border-radius: 4px;
	}

	.release-notes {
		background: #ffffff;
		border: 1px solid #cbd5e1;
		border-radius: 6px;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.release-notes-label {
		font-size: 0.8rem;
		font-weight: 700;
		color: #475569;
	}

	.release-notes-content {
		margin: 0;
		font-size: 0.88rem;
		color: #1e293b;
		white-space: pre-wrap;
		line-height: 1.45;
	}

	.available-tags-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		padding-top: 4px;
	}

	.tags-label {
		font-size: 0.8rem;
		color: #64748b;
		font-weight: 600;
	}

	.tags-list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.tag-chip {
		font-family: monospace;
		font-size: 0.78rem;
		padding: 2px 8px;
		border-radius: 4px;
		background: #ffffff;
		border: 1px solid #cbd5e1;
		color: #475569;
	}

	.tag-chip.active {
		background: #0f172a;
		color: #ffffff;
		border-color: #0f172a;
		font-weight: 700;
	}

	.apply-form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.backup-option-box {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.checkbox-label {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.9rem;
		font-weight: 600;
		color: #0f172a;
		cursor: pointer;
	}

	.backup-hint {
		font-size: 0.82rem;
		color: #64748b;
		padding-left: 24px;
	}

	.backup-hint.ok {
		color: #15803d;
	}

	.backup-hint a {
		color: #2563eb;
		text-decoration: underline;
		margin-left: 4px;
	}

	.actions-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12px;
	}

	.btn-primary,
	.btn-secondary {
		padding: 10px 18px;
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.15s ease;
	}

	.btn-primary {
		background: #2563eb;
		color: #ffffff;
		border: 1px solid #1d4ed8;
	}

	.btn-primary:hover:not(:disabled) {
		background: #1d4ed8;
	}

	.btn-secondary {
		background: #ffffff;
		color: #0f172a;
		border: 1px solid #cbd5e1;
	}

	.btn-secondary:hover:not(:disabled) {
		background: #f8fafc;
		border-color: #94a3b8;
	}

	.btn-primary:disabled,
	.btn-secondary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.disabled-reason {
		font-size: 0.82rem;
		color: #b45309;
	}

	.polling-box {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 16px;
		border-radius: 8px;
		background: #eff6ff;
		border: 1px solid #bfdbfe;
		color: #1e3a8a;
	}

	.spinner {
		width: 22px;
		height: 22px;
		border: 3px solid #93c5fd;
		border-top-color: #1d4ed8;
		border-radius: 50%;
		animation: spin 0.9s linear infinite;
		flex-shrink: 0;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.polling-text strong {
		display: block;
		font-size: 0.92rem;
		margin-bottom: 2px;
	}

	.polling-text p {
		margin: 0;
		font-size: 0.85rem;
		color: #1d4ed8;
	}
</style>
