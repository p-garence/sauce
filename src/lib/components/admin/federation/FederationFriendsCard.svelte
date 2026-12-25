<!--
  @component FederationFriendsCard
  @domain admin
  @description Gestion des instances amies (demande mutuelle, acceptation, ping, révocation et blocage).
  @responsibilities
  - Envoyer une demande d'amitié signée à un autre domaine Sauce.
  - Lister et traiter les demandes reçues, les instances amies actives, les demandes envoyées et les instances bloquées.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { FederatedInstanceRecord } from '#lib/types/index.ts';

	interface Props {
		instances: FederatedInstanceRecord[];
		federationActive: boolean;
	}

	let { instances, federationActive }: Props = $props();

	let domainInput = $state('');
	let busyKey = $state<string | null>(null);

	let incomingRequests = $derived(
		instances.filter((i) => i.trustLevel !== 'banned' && i.friendshipStatus === 'pending_in')
	);
	let friendInstances = $derived(
		instances.filter((i) => i.trustLevel !== 'banned' && i.friendshipStatus === 'accepted')
	);
	let outgoingRequests = $derived(
		instances.filter((i) => i.trustLevel !== 'banned' && i.friendshipStatus === 'pending_out')
	);
	let knownInstances = $derived(
		instances.filter((i) => i.trustLevel !== 'banned' && i.friendshipStatus === 'none')
	);
	let blockedInstances = $derived(instances.filter((i) => i.trustLevel === 'banned'));

	function formatLastSeen(date: Date | string | null): string {
		if (!date) return 'Jamais vérifié';
		try {
			return new Date(date).toLocaleString('fr-FR', {
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return '—';
		}
	}
</script>

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>Instances amies (mutuelles)</h2>
			<p class="subtitle">
				Ajoutez des serveurs de confiance : les deux administrateurs doivent valider l'amitié.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/addFriend"
		class="add-friend-form"
		{@attach enhance(() => {
			busyKey = 'add';
			return async ({ update, result }) => {
				await update();
				if (result.type === 'success') {
					domainInput = '';
				}
				busyKey = null;
			};
		})}
	>
		<input
			type="text"
			name="domain"
			bind:value={domainInput}
			placeholder="ex. amis.exemple.fr"
			disabled={!federationActive || busyKey !== null}
			required
		/>
		<button type="submit" class="btn-primary" disabled={!federationActive || busyKey !== null}>
			{busyKey === 'add' ? 'Envoi…' : "Demander l'amitié"}
		</button>
	</form>

	{#if !federationActive}
		<p class="helper-note">
			Activez la fédération ci-dessus pour envoyer ou accepter des demandes.
		</p>
	{/if}

	<!-- Demandes reçues -->
	{#if incomingRequests.length > 0}
		<div class="section-block">
			<h3>Demandes reçues ({incomingRequests.length})</h3>
			<div class="instance-list">
				{#each incomingRequests as inst (inst.id)}
					<div class="instance-row pending">
						<div class="inst-meta">
							<strong>{inst.displayName || inst.domain}</strong>
							<span class="domain">{inst.domain}</span>
							{#if inst.description}
								<p class="desc">{inst.description}</p>
							{/if}
						</div>
						<div class="inst-actions">
							<form
								method="POST"
								action="?/acceptFriend"
								{@attach enhance(() => {
									busyKey = `accept-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button
									type="submit"
									class="btn-sm success"
									disabled={!federationActive || busyKey !== null}
								>
									Accepter
								</button>
							</form>
							<form
								method="POST"
								action="?/revokeFriend"
								{@attach enhance(() => {
									busyKey = `reject-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>Refuser</button>
							</form>
							<form
								method="POST"
								action="?/blockInstance"
								{@attach enhance(() => {
									busyKey = `block-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm danger" disabled={busyKey !== null}>
									Bloquer
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Instances amies actives -->
	<div class="section-block">
		<h3>Instances amies ({friendInstances.length})</h3>
		{#if friendInstances.length === 0}
			<p class="empty-note">Aucune instance amie pour le moment.</p>
		{:else}
			<div class="instance-list">
				{#each friendInstances as inst (inst.id)}
					<div class="instance-row">
						<div class="inst-meta">
							<div class="title-row">
								<strong>{inst.displayName || inst.domain}</strong>
								<span class="badge-ally">Amie</span>
							</div>
							<span class="domain">{inst.domain}</span>
							<span class="seen">Dernière vérif. : {formatLastSeen(inst.lastSeenAt)}</span>
							{#if inst.lastError}
								<span class="error-line">Erreur : {inst.lastError}</span>
							{/if}
						</div>
						<div class="inst-actions">
							<form
								method="POST"
								action="?/pingInstance"
								{@attach enhance(() => {
									busyKey = `ping-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>
									{busyKey === `ping-${inst.id}` ? 'Test…' : 'Tester'}
								</button>
							</form>
							<form
								method="POST"
								action="?/revokeFriend"
								{@attach enhance(() => {
									busyKey = `revoke-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>Retirer</button>
							</form>
							<form
								method="POST"
								action="?/blockInstance"
								{@attach enhance(() => {
									busyKey = `block-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm danger" disabled={busyKey !== null}>
									Bloquer
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Demandes envoyées -->
	{#if outgoingRequests.length > 0}
		<div class="section-block">
			<h3>Demandes envoyées ({outgoingRequests.length})</h3>
			<div class="instance-list">
				{#each outgoingRequests as inst (inst.id)}
					<div class="instance-row">
						<div class="inst-meta">
							<strong>{inst.displayName || inst.domain}</strong>
							<span class="domain">{inst.domain} · En attente de validation</span>
						</div>
						<div class="inst-actions">
							<form
								method="POST"
								action="?/revokeFriend"
								{@attach enhance(() => {
									busyKey = `cancel-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>Annuler</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Autres instances externes découvertes (known) -->
	{#if knownInstances.length > 0}
		<div class="section-block">
			<h3>Instances externes découvertes ({knownInstances.length})</h3>
			<div class="instance-list">
				{#each knownInstances as inst (inst.id)}
					<div class="instance-row">
						<div class="inst-meta">
							<strong>{inst.displayName || inst.domain}</strong>
							<span class="domain">{inst.domain}</span>
							<span class="seen">Dernière vérif. : {formatLastSeen(inst.lastSeenAt)}</span>
						</div>
						<div class="inst-actions">
							<form
								method="POST"
								action="?/pingInstance"
								{@attach enhance(() => {
									busyKey = `ping-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>
									{busyKey === `ping-${inst.id}` ? 'Test…' : 'Tester'}
								</button>
							</form>
							<form
								method="POST"
								action="?/blockInstance"
								{@attach enhance(() => {
									busyKey = `block-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm danger" disabled={busyKey !== null}>
									Bloquer
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Instances bloquées -->
	{#if blockedInstances.length > 0}
		<div class="section-block">
			<h3>Instances bloquées ({blockedInstances.length})</h3>
			<div class="instance-list">
				{#each blockedInstances as inst (inst.id)}
					<div class="instance-row blocked">
						<div class="inst-meta">
							<strong>{inst.displayName || inst.domain}</strong>
							<span class="domain">{inst.domain}</span>
						</div>
						<div class="inst-actions">
							<form
								method="POST"
								action="?/unblockInstance"
								{@attach enhance(() => {
									busyKey = `unblock-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm" disabled={busyKey !== null}>Débloquer</button>
							</form>
							<form
								method="POST"
								action="?/deleteInstance"
								{@attach enhance(() => {
									busyKey = `del-${inst.id}`;
									return async ({ update }) => {
										await update();
										busyKey = null;
									};
								})}
							>
								<input type="hidden" name="instanceId" value={inst.id} />
								<button type="submit" class="btn-sm danger" disabled={busyKey !== null}>
									Supprimer
								</button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</section>

<style>
	.fed-card {
		gap: 18px;
	}

	.add-friend-form {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}

	.add-friend-form input {
		flex: 1;
		min-width: 220px;
		padding: 10px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		font-size: 0.92rem;
	}

	.helper-note,
	.empty-note {
		margin: 0;
		font-size: 0.86rem;
		color: var(--text-muted);
	}

	.section-block {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 8px;
		border-top: 1px solid var(--border-subtle);
	}

	.section-block h3 {
		margin: 0;
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.instance-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.instance-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
		background: var(--bg-page);
		flex-wrap: wrap;
	}

	.instance-row.pending {
		border-color: var(--info-border);
		background: var(--info-soft);
	}

	.instance-row.blocked {
		border-color: var(--danger-border);
		background: var(--danger-soft);
	}

	.inst-meta {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.title-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.badge-ally {
		font-size: 0.72rem;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-full);
		background: var(--success-soft);
		color: var(--success-text);
	}

	.domain,
	.seen {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.desc {
		margin: 4px 0 0;
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.error-line {
		font-size: 0.8rem;
		color: var(--danger-text);
	}

	.inst-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.btn-sm {
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-secondary);
		border-radius: 7px;
		padding: 6px 12px;
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-sm.success {
		background: var(--success);
		border-color: #16a34a;
		color: var(--text-on-accent);
	}

	.btn-sm.danger {
		background: var(--bg-surface);
		border-color: var(--danger-border);
		color: var(--danger-hover);
	}

	.btn-sm:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
