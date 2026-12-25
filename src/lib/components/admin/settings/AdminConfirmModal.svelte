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
	import { t } from '#lib/i18n/index.ts';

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
			? t('admin.privacy.confirmPrivateTitle')
			: t('admin.privacy.confirmPublicTitle')
	);
</script>

<Modal {isOpen} title={modalTitle} maxWidth="520px" onclose={() => !loading && onCancel()}>
	<div class="confirm-body">
		{#if targetStatus === 'private'}
			<p class="warning-text">
				{t('admin.privacy.confirmPrivateWarning')}
			</p>
			<ul class="impact-list">
				<li>{t('admin.privacy.confirmPrivateItem1')}</li>
				<li>{t('admin.privacy.confirmPrivateItem2')}</li>
				<li>{t('admin.privacy.confirmPrivateItem3')}</li>
				<li>{t('admin.privacy.confirmPrivateItem4')}</li>
			</ul>
		{:else}
			<p class="info-text">
				{t('admin.privacy.confirmPublicInfo')}
			</p>
			<ul class="impact-list">
				<li>{t('admin.privacy.confirmPublicItem1')}</li>
				<li>{t('admin.privacy.confirmPublicItem2')}</li>
				<li>{t('admin.privacy.confirmPublicItem3')}</li>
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
			{t('admin.privacy.confirmCancel')}
		</button>
		<button
			type="button"
			class="admin-btn {targetStatus === 'private' ? 'admin-btn-danger' : 'admin-btn-primary'}"
			onclick={onConfirm}
			disabled={loading}
		>
			{loading
				? t('admin.privacy.confirmSaving')
				: targetStatus === 'private'
					? t('admin.privacy.confirmPrivateBtn')
					: t('admin.privacy.confirmPublicBtn')}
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
