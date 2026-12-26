<script lang="ts">
	import { untrack, onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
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
		if (!iso) return t('admin.updates.dateNotProvided');
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return formatFullDate(d, { withTime: true });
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
		pollStatusText = t('admin.updates.pollDownloading');

		let attempts = 0;
		let sawContainerDown = false;

		pollInterval = setInterval(async () => {
			attempts += 1;
			try {
				const res = await fetch(resolve('api/version'), { cache: 'no-store' });

				if (!res.ok) {
					sawContainerDown = true;
					pollStatusText = t('admin.updates.pollRestarting');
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
					pollCompletedMessage = t('admin.updates.pollCompleted', { version: reportedVersion });
					await invalidateAll();
					return;
				}

				if (attempts >= 20) {
					stopPolling();
					isPollingRestart = false;
					pollCompletedMessage = t('admin.updates.pollResponding', { version: reportedVersion });
					await invalidateAll();
				}
			} catch {
				sawContainerDown = true;
				pollStatusText = t('admin.updates.pollReconnecting');
			}
		}, 3000);
	}

	onDestroy(() => {
		stopPolling();
	});
</script>

<!--
  @component AdminUpdatesPage
  @domain admin
  @description Page d'administration permettant de vérifier la disponibilité d'une mise à jour sur le registre Docker et de mettre à jour l'instance en un clic.
  @responsibilities
    - Afficher la version actuelle de l'instance et l'état de la configuration Docker / Watchtower
    - Vérifier les nouvelles versions publiées sur le serveur configuré dans UPDATE_SERVER_URL
    - Permettre de déclencher une sauvegarde WebDAV préalable puis la mise à jour du conteneur avec suivi de redémarrage
-->

<div class="updates-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.updates.pageTitle')}</h1>
			<p class="page-desc">
				{#if data.configStatus.isManagedHosting}
					{t('admin.updates.pageDescManaged')}
				{:else}
					{t('admin.updates.pageDescSelfHosted')}
				{/if}
			</p>
		</div>
	</header>

	{#if form?.message && !isPollingRestart}
		<div class={['feedback-banner', { error: !form.success, success: form.success }]}>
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
				<h2 class="card-title">{t('admin.updates.installedVersionTitle')}</h2>
				<span class="version-badge current">v{currentVersion}</span>
			</div>

			<dl class="info-list">
				<div class="info-row">
					<dt>{t('admin.updates.publishedDateLabel')}</dt>
					<dd>{formatIsoDate(checkState.current.publishedAt)}</dd>
				</div>
				{#if !data.configStatus.isManagedHosting || data.configStatus.dockerImage}
					<div class="info-row">
						<dt>{t('admin.updates.dockerImageLabel')}</dt>
						<dd class="mono">
							{data.configStatus.dockerImage || t('admin.updates.dockerImageUndefined')}
						</dd>
					</div>
				{/if}
				{#if checkState.current.changelog}
					<div class="info-row column">
						<dt>{t('admin.updates.currentNotesLabel')}</dt>
						<dd class="changelog-box">{checkState.current.changelog}</dd>
					</div>
				{/if}
			</dl>
		</section>

		<section class="card">
			<div class="card-header-row">
				<h2 class="card-title">{t('admin.updates.serviceConfigTitle')}</h2>
				{#if data.configStatus.isManagedHosting}
					<span class="status-pill ok">{t('admin.updates.managedHostingPill')}</span>
				{:else}
					<span class={['status-pill', { ok: canTriggerUpdate, warn: !canTriggerUpdate }]}>
						{canTriggerUpdate
							? t('admin.updates.statusOperational')
							: t('admin.updates.statusIncomplete')}
					</span>
				{/if}
			</div>

			{#if data.configStatus.isManagedHosting}
				<p class="card-subtitle">
					{t('admin.updates.managedHostingDesc')}
				</p>
			{:else}
				<dl class="info-list">
					<div class="info-row">
						<dt>{t('admin.updates.updateServerUrlLabel')}</dt>
						<dd class="mono">
							{data.configStatus.updateServerUrl || t('admin.updates.notConfiguredEnv')}
						</dd>
					</div>
					<div class="info-row">
						<dt>{t('admin.updates.updateTokenLabel')}</dt>
						<dd>
							{#if data.configStatus.hasUpdateToken}
								<span class="text-ok">{t('admin.updates.configured')}</span>
							{:else}
								<span class="text-err">{t('admin.updates.missingEnv')}</span>
							{/if}
						</dd>
					</div>
					<div class="info-row">
						<dt>{t('admin.updates.watchtowerLabel')}</dt>
						<dd class="mono">{data.configStatus.updaterApiUrl}</dd>
					</div>
				</dl>
			{/if}
		</section>
	</div>

	{#if !data.configStatus.isManagedHosting}
		<!-- 2. RECHERCHE DE MISE À JOUR SUR LE REGISTRE -->
		<section class="card">
			<div class="card-header-row wrap">
				<div>
					<h2 class="card-title">{t('admin.updates.registryStatusTitle')}</h2>
					<p class="card-subtitle">
						{t('admin.updates.registryStatusDesc')}
					</p>
				</div>

				<form
					method="POST"
					action="?/checkUpdate"
					{@attach enhance(() => {
						isChecking = true;
						pollCompletedMessage = '';
						return async ({ update }) => {
							await update();
							isChecking = false;
						};
					})}
				>
					<button type="submit" class="btn-secondary" disabled={isChecking || isPollingRestart}>
						{isChecking ? t('admin.updates.checking') : t('admin.updates.checkButton')}
					</button>
				</form>
			</div>

			{#if checkState.error}
				<div class="inline-alert warning">
					<strong>{t('admin.updates.infoLabel')}</strong>
					<span>{checkState.error}</span>
				</div>
			{:else if checkState.latest}
				<div class={['update-comparison-box', { 'has-update': hasUpdate }]}>
					<div class="comparison-main">
						<div class="comparison-status">
							{#if hasUpdate}
								<span class="badge-update-available">
									{t('admin.updates.badgeUpdateAvailable')}
								</span>
								<h3>{t('admin.updates.versionReady', { version: checkState.latest.version })}</h3>
							{:else}
								<span class="badge-up-to-date">{t('admin.updates.badgeUpToDate')}</span>
								<h3>{t('admin.updates.usingLatest', { version: currentVersion })}</h3>
							{/if}
							<span class="comparison-date">
								{t('admin.updates.publishedOn', {
									date: formatIsoDate(checkState.latest.publishedAt)
								})}
							</span>
						</div>
					</div>

					{#if checkState.latest.changelog}
						<div class="release-notes">
							<span class="release-notes-label">
								{t('admin.updates.releaseNotesLabel', { version: checkState.latest.version })}
							</span>
							<p class="release-notes-content">{checkState.latest.changelog}</p>
						</div>
					{/if}

					{#if checkState.availableVersions.length > 0}
						<div class="available-tags-row">
							<span class="tags-label">{t('admin.updates.availableTagsLabel')}</span>
							<div class="tags-list">
								{#each checkState.availableVersions.slice(0, 8) as ver (ver)}
									<span class={['tag-chip', { active: ver === currentVersion }]}>v{ver}</span>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</section>

		<!-- 3. DÉCLENCHEMENT DE LA MISE À JOUR -->
		<section class="card">
			<h2 class="card-title">{t('admin.updates.triggerTitle')}</h2>
			<p class="card-subtitle">
				{t('admin.updates.triggerDesc')}
			</p>

			{#if isPollingRestart}
				<div class="polling-box" role="status" aria-live="polite">
					<div class="spinner"></div>
					<div class="polling-text">
						<strong>{t('admin.updates.pollingTitle')}</strong>
						<p>{pollStatusText}</p>
					</div>
				</div>
			{:else}
				<form
					method="POST"
					action="?/applyUpdate"
					class="apply-form"
					{@attach enhance(({ cancel }) => {
						const confirmText = hasUpdate
							? t('admin.updates.confirmUpgrade', {
									current: currentVersion,
									latest: latestVersion ?? ''
								})
							: t('admin.updates.confirmForceSync', { current: currentVersion });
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
					})}
				>
					<input type="hidden" name="runBackupFirst" value={runBackupFirst ? 'true' : 'false'} />

					<div class="backup-option-box">
						<label class="checkbox-label">
							<input
								type="checkbox"
								bind:checked={runBackupFirst}
								disabled={data.activeBackupCount === 0 || isApplying}
							/>
							<span>{t('admin.updates.backupBeforeUpdate')}</span>
						</label>

						{#if data.activeBackupCount > 0}
							<span class="backup-hint ok">
								{t('admin.updates.activeBackupsCount', { count: data.activeBackupCount })}
							</span>
						{:else}
							<span class="backup-hint">
								{t('admin.updates.noActiveBackups')}
								<a href={resolve('admin/backups')}>{t('admin.updates.configureBackupLink')}</a>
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
								{t('admin.updates.preparing')}
							{:else if hasUpdate}
								{t('admin.updates.updateToButton', { version: latestVersion ?? '' })}
							{:else}
								{t('admin.updates.forceSyncButton')}
							{/if}
						</button>

						{#if !canTriggerUpdate}
							<span class="disabled-reason">
								{#if data.configStatus.isManagedHosting}
									{t('admin.updates.managedDisabledReason')}
								{:else}
									{t('admin.updates.selfHostedDisabledReason')}
								{/if}
							</span>
						{/if}
					</div>
				</form>
			{/if}
		</section>
	{/if}
</div>

<style>
	.updates-page {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	.feedback-banner {
		padding: 12px 16px;
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		font-weight: 600;
	}

	.feedback-banner.success {
		background: var(--success-soft);
		color: var(--success-text);
		border: 1px solid var(--success-border);
	}

	.feedback-banner.error {
		background: var(--danger-soft);
		color: var(--danger-text);
		border: 1px solid var(--danger-border);
	}

	.cards-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 16px;
	}

	.card {
		box-shadow: var(--shadow-sm);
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
		font-size: 1.08rem;
	}

	.card-subtitle {
		margin: 4px 0 0 0;
		font-size: 0.88rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.version-badge {
		font-family: monospace;
		font-size: 0.9rem;
		font-weight: 700;
		padding: 4px 10px;
		border-radius: var(--radius-sm);
	}

	.version-badge.current {
		background: var(--info-soft);
		color: var(--accent-text);
		border: 1px solid var(--info-border);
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
		border-bottom: 1px solid var(--border-subtle);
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
		color: var(--text-muted);
		font-weight: 500;
	}

	.info-row dd {
		margin: 0;
		color: var(--text-primary);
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
		color: var(--success-text);
	}

	.text-err {
		color: var(--danger-hover);
	}

	.changelog-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		padding: 8px 10px;
		font-weight: 400 !important;
		color: var(--text-secondary) !important;
		font-size: 0.85rem;
		line-height: 1.4;
		box-sizing: border-box;
	}

	.inline-alert {
		padding: 12px 14px;
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.inline-alert.warning {
		background: var(--warning-soft);
		border: 1px solid var(--warning-border);
		color: var(--warning-text);
	}

	.update-comparison-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.update-comparison-box.has-update {
		background: var(--info-soft);
		border-color: var(--info-border);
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
		color: var(--text-primary);
	}

	.comparison-date {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.badge-update-available {
		background: var(--accent);
		color: var(--text-on-accent);
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 3px 8px;
		border-radius: var(--radius-xs);
	}

	.badge-up-to-date {
		background: var(--success-soft);
		color: var(--success-text);
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 3px 8px;
		border-radius: var(--radius-xs);
	}

	.release-notes {
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.release-notes-label {
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--text-secondary);
	}

	.release-notes-content {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-heading);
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
		color: var(--text-muted);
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
		border-radius: var(--radius-xs);
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
	}

	.tag-chip.active {
		background: var(--bg-inverted);
		color: var(--text-on-inverted);
		border-color: var(--bg-inverted);
		font-weight: 700;
	}

	.apply-form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.backup-option-box {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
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
		color: var(--text-primary);
		cursor: pointer;
	}

	.backup-hint {
		font-size: 0.82rem;
		color: var(--text-muted);
		padding-left: 24px;
	}

	.backup-hint.ok {
		color: var(--success-text);
	}

	.backup-hint a {
		color: var(--accent-text);
		text-decoration: underline;
		margin-left: 4px;
	}

	.actions-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12px;
	}

	.disabled-reason {
		font-size: 0.82rem;
		color: var(--warning-text);
	}

	.polling-box {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 16px;
		border-radius: var(--radius-md);
		background: var(--info-soft);
		border: 1px solid var(--info-border);
		color: var(--accent-text);
	}

	.spinner {
		width: 22px;
		height: 22px;
		border: 3px solid var(--info-border);
		border-top-color: var(--accent);
		border-radius: 50%;
		animation: ui-spin 0.9s linear infinite;
		flex-shrink: 0;
	}

	.polling-text strong {
		display: block;
		font-size: 0.92rem;
		margin-bottom: 2px;
	}

	.polling-text p {
		margin: 0;
		font-size: 0.85rem;
		color: var(--accent-text);
	}
</style>
