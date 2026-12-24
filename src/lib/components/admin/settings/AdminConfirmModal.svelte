<!--
  @component AdminConfirmModal
  @domain admin
  @description Boîte de dialogue de confirmation sobre pour la bascule du mode de l'instance (Public vs Privé).
  @responsibilities
    - Présenter clairement les conséquences de la bascule de visibilité globale de l'instance.
    - Exiger une confirmation explicite de l'administrateur avant diffusion de la notification système.
-->
<script lang="ts">
	import Modal from '#lib/components/ui/Modal.svelte';

	interface Props {
		/** Indique si la modale est visible */
		isOpen: boolean;
		/** Nouveau mode visé ('public' ou 'private') */
		targetStatus: 'public' | 'private';
		/** En cours de traitement serveur */
		loading?: boolean;
		/** Callback appelé lors de la confirmation */
		onConfirm: () => void;
		/** Callback appelé lors de l'annulation ou fermeture */
		onCancel: () => void;
	}

	let { isOpen, targetStatus, loading = false, onConfirm, onCancel }: Props = $props();

	let modalTitle = $derived(
		targetStatus === 'private'
			? "Basculer l'instance en mode Privé"
			: "Basculer l'instance en mode Public"
	);
</script>

<Modal {isOpen} title={modalTitle} maxWidth="520px" onclose={() => !loading && onCancel()}>
	<div class="confirm-body">
		{#if targetStatus === 'private'}
			<p class="warning-text">
				Attention : En mode privé, seuls les utilisateurs connectés auront accès à l'instance. Les
				visiteurs anonymes seront automatiquement redirigés vers la page de connexion.
			</p>
			<ul class="impact-list">
				<li>Les publications marquées comme publiques ne seront plus accessibles sur le web.</li>
				<li>
					Un badge informatif sera affiché sur les publications publiques existantes sans altérer la
					base de données.
				</li>
				<li>
					L'option de publication publique sera retirée de l'éditeur de post pour les nouveaux
					contenus.
				</li>
				<li>
					Une notification système sera diffusée à l'ensemble des utilisateurs pour les en informer.
				</li>
			</ul>
		{:else}
			<p class="info-text">
				En mode public, les publications créées avec la visibilité publique redeviendront
				accessibles aux visiteurs non connectés.
			</p>
			<ul class="impact-list">
				<li>L'accès au flux public et aux profils sera de nouveau ouvert aux visiteurs.</li>
				<li>L'option de publication publique sera réactivée dans l'éditeur de post.</li>
				<li>
					Une notification système sera diffusée à l'ensemble des utilisateurs pour les en informer.
				</li>
			</ul>
		{/if}
	</div>

	{#snippet footer()}
		<button
			type="button"
			class="admin-btn admin-btn-secondary"
			onclick={onCancel}
			disabled={loading}
		>
			Annuler
		</button>
		<button
			type="button"
			class="admin-btn {targetStatus === 'private' ? 'admin-btn-danger' : 'admin-btn-primary'}"
			onclick={onConfirm}
			disabled={loading}
		>
			{loading
				? 'Enregistrement en cours...'
				: targetStatus === 'private'
					? 'Confirmer le passage en privé'
					: 'Confirmer le passage en public'}
		</button>
	{/snippet}
</Modal>

<style>
	.confirm-body {
		font-size: 0.92rem;
		line-height: 1.55;
		color: var(--text-secondary);
	}

	.warning-text {
		background: var(--warning-soft);
		border-left: 4px solid var(--warning);
		padding: 10px var(--space-3);
		border-radius: var(--radius-xs);
		color: var(--warning-text);
		font-weight: 500;
		margin: 0 0 14px;
	}

	.info-text {
		background: var(--accent-soft);
		border-left: 4px solid var(--accent);
		padding: 10px var(--space-3);
		border-radius: var(--radius-xs);
		color: var(--accent-text);
		font-weight: 500;
		margin: 0 0 14px;
	}

	.impact-list {
		margin: 0;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.impact-list li {
		color: var(--text-secondary);
	}
</style>
