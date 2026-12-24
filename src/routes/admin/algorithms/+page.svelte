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
	import type { ActionData, PageData } from './$types';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	let busyAction = $state<string | null>(null);

	function formatSyncDate(iso: string | null): string {
		if (!iso) return 'Jamais synchronisé';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return 'Date inconnue';
		return d.toLocaleString('fr-FR', {
			dateStyle: 'short',
			timeStyle: 'short'
		});
	}
</script>

<div class="admin-page admin-algorithms-page">
	<header class="page-header">
		<h1 class="page-title">Algorithmes de recommandation</h1>
		<p class="page-desc">
			Connectez un ou plusieurs moteurs <code>social_reco</code> et choisissez les algorithmes disponibles
			dans le Store des membres. Tant qu'aucun algorithme n'est actif, l'onglet Algorithmes reste masqué
			chez les utilisateurs.
		</p>
	</header>

	{#if form?.message}
		<Alert variant={form.success ? 'success' : 'error'}>
			{form.message}
		</Alert>
	{/if}

	<div class="metrics-grid">
		<div class="metric-card">
			<span class="metric-label">Serveurs configurés</span>
			<span class="metric-value">{data.servers.length}</span>
			<span class="metric-desc">
				{data.servers.filter((s) => s.isEnabled).length} actif(s)
			</span>
		</div>
		<div class="metric-card">
			<span class="metric-label">Algorithmes dans le Store</span>
			<span class="metric-value">{data.activeAlgosCount}</span>
			<span class="metric-desc">
				{data.activeAlgosCount > 0
					? 'Onglet Algorithmes visible dans les paramètres utilisateur'
					: 'Onglet Algorithmes masqué pour les membres'}
			</span>
		</div>
	</div>

	<section class="fed-card">
		<div class="card-header">
			<div>
				<h2>Connecter un serveur social_reco</h2>
				<p class="subtitle">
					Seuls les posts publics locaux d'auteurs publics sont indexés. Les interactions ne sont
					transmises (sous pseudonyme HMAC) que pour les membres ayant choisi le consentement total.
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
					<label class="form-label" for="reco-server-name">Nom d'affichage</label>
					<input
						id="reco-server-name"
						name="name"
						type="text"
						class="form-input"
						placeholder="Moteur officiel Sauce"
						required
						minlength="2"
						maxlength="80"
					/>
					<span class="field-hint">Affiché dans le Store d'algorithmes des membres.</span>
				</div>

				<div class="form-group">
					<label class="form-label" for="reco-server-url">URL du service</label>
					<input
						id="reco-server-url"
						name="baseUrl"
						type="url"
						class="form-input"
						placeholder="http://localhost:4550"
						required
					/>
					<span class="field-hint">Adresse HTTP/HTTPS interne ou publique de social_reco.</span>
				</div>

				<div class="form-group">
					<label class="form-label" for="reco-server-token">Jeton API Bearer</label>
					<input
						id="reco-server-token"
						name="apiToken"
						type="password"
						class="form-input"
						placeholder="Minimum 16 caractères"
						autocomplete="off"
						required
						minlength="16"
					/>
					<span class="field-hint">
						Correspond à RECO_API_TOKEN (ou RECO_DOMAIN_TOKENS) sur le serveur cible.
					</span>
				</div>
			</div>

			<div class="form-actions">
				<button type="submit" class="btn-primary" disabled={busyAction === 'addServer'}>
					{busyAction === 'addServer' ? 'Connexion en cours...' : 'Tester et ajouter le serveur'}
				</button>
			</div>
		</form>
	</section>

	{#if data.servers.length === 0}
		<section class="fed-card">
			<p class="empty-note">
				Aucun serveur de recommandation n'est configuré sur cette instance. Vous pouvez en ajouter
				un ci-dessus ou définir <code>RECO_SERVICE_URL</code> et <code>RECO_API_TOKEN</code> dans le
				fichier <code>.env</code>.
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
								{server.isEnabled ? 'Actif' : 'Désactivé'}
							</span>
						</div>
						<p class="subtitle">
							<code>{server.baseUrl}</code> — Dernière synchronisation :
							{formatSyncDate(server.lastSyncedAt)}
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
								{busyAction === `sync:${server.id}` ? 'Synchronisation...' : 'Synchroniser'}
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
									? 'Indexation...'
									: 'Indexer les posts publics'}
							</button>
						</form>

						<form method="POST" action="?/toggleServer" {@attach enhance()}>
							<input type="hidden" name="serverId" value={server.id} />
							<input type="hidden" name="isEnabled" value={server.isEnabled ? 'false' : 'true'} />
							<button type="submit" class="btn-secondary btn-sm">
								{server.isEnabled ? 'Désactiver' : 'Activer'}
							</button>
						</form>

						<form
							method="POST"
							action="?/deleteServer"
							{@attach enhance(({ cancel }) => {
								if (
									typeof window !== 'undefined' &&
									!window.confirm(`Supprimer le serveur "${server.name}" ?`)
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
							<button type="submit" class="btn-danger btn-sm">Supprimer</button>
						</form>
					</div>
				</div>

				<div class="sub-section">
					<div>
						<h3 class="sub-section-title">Catalogue d'algorithmes exposés dans le Store</h3>
						<p class="sub-section-desc">
							Cochez les algorithmes que les membres peuvent consulter, paramétrer et installer
							comme flux personnalisé.
						</p>
					</div>

					{#if server.cachedAlgorithms.length === 0}
						<p class="empty-note">
							Aucun algorithme en cache. Cliquez sur « Synchroniser » pour récupérer le catalogue du
							serveur.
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
													Paramètres réglables : {algo.paramsSchema.map((p) => p.label).join(', ')}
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
										? 'Enregistrement...'
										: 'Enregistrer la sélection'}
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

	.status-pill {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--bg-subtle);
		color: var(--text-muted);
		border: 1px solid var(--border-default);
	}

	.status-pill.enabled {
		background: #dcfce7;
		color: var(--success-text);
		border-color: var(--success-border);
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
		border-radius: 8px;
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
		border-radius: 4px;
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
