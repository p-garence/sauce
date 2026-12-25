<!--
  @component AdminAlgorithmsPage
  @domain admin
  @description Page d'administration des serveurs de recommandation (`social_reco`) et sélection des algorithmes exposés dans le Store utilisateur.
  @responsibilities
    - Connecter un ou plusieurs moteurs externes social_reco (URL + jeton API masqué)
    - Tester la connexion, synchroniser les manifestes d'algorithmes et lancer l'indexation des posts publics locaux
    - Activer ou désactiver les algorithmes proposés aux membres dans l'onglet Algorithmes des paramètres
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	let busyAction = $state<string | null>(null);

	function formatSyncDate(iso: string | null): string {
		if (!iso) return t('admin.algorithms.neverSynced');
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return t('admin.algorithms.unknownDate');
		return formatFullDate(d, { withTime: true });
	}
</script>

<div class="admin-page admin-algorithms-page">
	<header class="page-header">
		<h1 class="page-title">{t('admin.algorithms.pageTitle')}</h1>
		<p class="page-desc">
			{t('admin.algorithms.pageDescPrefix')} <code>social_reco</code>
			{t('admin.algorithms.pageDescSuffix')}
		</p>
	</header>

	{#if form?.message}
		<Alert variant={form.success ? 'success' : 'error'}>
			{form.message}
		</Alert>
	{/if}

	<div class="metrics-grid">
		<div class="metric-card">
			<span class="metric-label">{t('admin.algorithms.metricServers')}</span>
			<span class="metric-value">{data.servers.length}</span>
			<span class="metric-desc">
				{t('admin.algorithms.metricServersActive', {
					count: data.servers.filter((s) => s.isEnabled).length
				})}
			</span>
		</div>
		<div class="metric-card">
			<span class="metric-label">{t('admin.algorithms.metricStoreAlgos')}</span>
			<span class="metric-value">{data.activeAlgosCount}</span>
			<span class="metric-desc">
				{data.activeAlgosCount > 0
					? t('admin.algorithms.metricTabVisible')
					: t('admin.algorithms.metricTabHidden')}
			</span>
		</div>
	</div>

	<section class="fed-card">
		<div class="card-header">
			<div>
				<h2>{t('admin.algorithms.connectTitle')}</h2>
				<p class="subtitle">
					{t('admin.algorithms.connectDesc')}
				</p>
			</div>
		</div>

		<form
			method="POST"
			action="?/addServer"
			class="settings-form"
			{@attach enhance(() => {
				busyAction = 'addServer';
				return async ({ update }) => {
					await update();
					busyAction = null;
				};
			})}
		>
			<div class="form-grid">
				<div class="form-group">
					<label class="form-label" for="reco-server-name">
						{t('admin.algorithms.displayNameLabel')}
					</label>
					<input
						id="reco-server-name"
						name="name"
						type="text"
						class="form-input"
						placeholder={t('admin.algorithms.displayNamePlaceholder')}
						required
						minlength="2"
						maxlength="80"
					/>
					<span class="field-hint">{t('admin.algorithms.displayNameHint')}</span>
				</div>

				<div class="form-group">
					<label class="form-label" for="reco-server-url">
						{t('admin.algorithms.serviceUrlLabel')}
					</label>
					<input
						id="reco-server-url"
						name="baseUrl"
						type="url"
						class="form-input"
						placeholder="http://localhost:4550"
						required
					/>
					<span class="field-hint">{t('admin.algorithms.serviceUrlHint')}</span>
				</div>

				<div class="form-group">
					<label class="form-label" for="reco-server-token">
						{t('admin.algorithms.apiTokenLabel')}
					</label>
					<input
						id="reco-server-token"
						name="apiToken"
						type="password"
						class="form-input"
						placeholder={t('admin.algorithms.apiTokenPlaceholder')}
						autocomplete="off"
						required
						minlength="16"
					/>
					<span class="field-hint">
						{t('admin.algorithms.apiTokenHint')}
					</span>
				</div>
			</div>

			<div class="form-actions">
				<button type="submit" class="btn-primary" disabled={busyAction === 'addServer'}>
					{busyAction === 'addServer'
						? t('admin.algorithms.connecting')
						: t('admin.algorithms.testAndAddButton')}
				</button>
			</div>
		</form>
	</section>

	{#if data.servers.length === 0}
		<section class="fed-card">
			<p class="empty-note">
				{t('admin.algorithms.emptyNotePart1')} <code>RECO_SERVICE_URL</code>
				{t('admin.algorithms.emptyNotePart2')} <code>RECO_API_TOKEN</code>
				{t('admin.algorithms.emptyNotePart3')} <code>.env</code>.
			</p>
		</section>
	{:else}
		{#each data.servers as server (server.id)}
			<section class="fed-card">
				<div class="card-header">
					<div>
						<div class="server-title-row">
							<h2>{server.name}</h2>
							<span class={['status-pill', { enabled: server.isEnabled }]}>
								{server.isEnabled
									? t('admin.algorithms.statusActive')
									: t('admin.algorithms.statusDisabled')}
							</span>
						</div>
						<p class="subtitle">
							<code>{server.baseUrl}</code> —
							{t('admin.algorithms.lastSync', { date: formatSyncDate(server.lastSyncedAt) })}
						</p>
					</div>

					<div class="server-toolbar">
						<form
							method="POST"
							action="?/syncServer"
							{@attach enhance(() => {
								busyAction = `sync:${server.id}`;
								return async ({ update }) => {
									await update();
									busyAction = null;
								};
							})}
						>
							<input type="hidden" name="serverId" value={server.id} />
							<button
								type="submit"
								class="btn-secondary btn-sm"
								disabled={busyAction === `sync:${server.id}`}
							>
								{busyAction === `sync:${server.id}`
									? t('admin.algorithms.syncing')
									: t('admin.algorithms.syncButton')}
							</button>
						</form>

						<form
							method="POST"
							action="?/backfillPosts"
							{@attach enhance(() => {
								busyAction = `backfill:${server.id}`;
								return async ({ update }) => {
									await update();
									busyAction = null;
								};
							})}
						>
							<input type="hidden" name="serverId" value={server.id} />
							<button
								type="submit"
								class="btn-secondary btn-sm"
								disabled={busyAction === `backfill:${server.id}`}
							>
								{busyAction === `backfill:${server.id}`
									? t('admin.algorithms.indexing')
									: t('admin.algorithms.indexPostsButton')}
							</button>
						</form>

						<form method="POST" action="?/toggleServer" {@attach enhance()}>
							<input type="hidden" name="serverId" value={server.id} />
							<input type="hidden" name="isEnabled" value={server.isEnabled ? 'false' : 'true'} />
							<button type="submit" class="btn-secondary btn-sm">
								{server.isEnabled
									? t('admin.algorithms.disableButton')
									: t('admin.algorithms.enableButton')}
							</button>
						</form>

						<form
							method="POST"
							action="?/deleteServer"
							{@attach enhance(({ cancel }) => {
								if (
									typeof window !== 'undefined' &&
									!window.confirm(t('admin.algorithms.deleteConfirm', { name: server.name }))
								) {
									cancel();
									return;
								}
								return async ({ update }) => {
									await update();
								};
							})}
						>
							<input type="hidden" name="serverId" value={server.id} />
							<button type="submit" class="btn-danger btn-sm">
								{t('admin.algorithms.deleteButton')}
							</button>
						</form>
					</div>
				</div>

				<div class="sub-section">
					<div>
						<h3 class="sub-section-title">{t('admin.algorithms.catalogTitle')}</h3>
						<p class="sub-section-desc">
							{t('admin.algorithms.catalogDesc')}
						</p>
					</div>

					{#if server.cachedAlgorithms.length === 0}
						<p class="empty-note">
							{t('admin.algorithms.catalogEmpty')}
						</p>
					{:else}
						<form
							method="POST"
							action="?/updateAlgos"
							class="algos-form"
							{@attach enhance(() => {
								busyAction = `algos:${server.id}`;
								return async ({ update }) => {
									await update();
									busyAction = null;
								};
							})}
						>
							<input type="hidden" name="serverId" value={server.id} />

							<div class="algo-list">
								{#each server.cachedAlgorithms as algo (algo.id)}
									{const isChecked = $derived(server.enabledAlgoIds.includes(algo.id))}
									<label class="algo-row">
										<input
											type="checkbox"
											name="enabledAlgoIds"
											value={algo.id}
											checked={isChecked}
										/>
										<div class="algo-meta">
											<div class="algo-meta-top">
												<span class="algo-name">{algo.name}</span>
												<code class="algo-id">{algo.id}</code>
												<span class="algo-version">v{algo.version}</span>
											</div>
											<p class="algo-desc">{algo.description}</p>
											{#if algo.paramsSchema.length > 0}
												<span class="algo-params-hint">
													{t('admin.algorithms.tunableParams', {
														params: algo.paramsSchema.map((p) => p.label).join(', ')
													})}
												</span>
											{/if}
										</div>
									</label>
								{/each}
							</div>

							<div class="form-actions">
								<button
									type="submit"
									class="btn-primary btn-sm"
									disabled={busyAction === `algos:${server.id}`}
								>
									{busyAction === `algos:${server.id}`
										? t('admin.algorithms.saving')
										: t('admin.algorithms.saveSelectionButton')}
								</button>
							</div>
						</form>
					{/if}
				</div>
			</section>
		{/each}
	{/if}
</div>

<style>
	.admin-algorithms-page {
		max-width: 960px;
	}

	.server-title-row {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.server-toolbar {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.empty-note {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-muted);
		line-height: 1.5;
	}

	.algos-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.algo-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.algo-row {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 14px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--bg-page);
		cursor: pointer;
	}

	.algo-row input[type='checkbox'] {
		margin-top: 3px;
		flex-shrink: 0;
	}

	.algo-meta {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.algo-meta-top {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.algo-name {
		font-weight: 600;
		font-size: 0.95rem;
		color: var(--text-primary);
	}

	.algo-id {
		font-size: 0.78rem;
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		color: var(--text-secondary);
	}

	.algo-version {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.algo-desc {
		margin: 0;
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.algo-params-hint {
		font-size: 0.78rem;
		color: var(--text-muted);
	}
</style>
