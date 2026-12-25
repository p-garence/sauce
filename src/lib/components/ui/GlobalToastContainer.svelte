<!--
  @component GlobalToastContainer
  @domain ui
  @description Conteneur global des notifications toast (info, succès, erreur, progression d'upload et traitement vidéo).
  @responsibilities
  - Afficher les toasts actifs au-dessus de l'interface sans bloquer la navigation.
  - Afficher une barre de progression (déterminée ou indéterminée) pour les tâches longues.
  - Gérer les boutons d'action (ex: "Voir le post") et la fermeture manuelle.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { fly } from 'svelte/transition';
	import { toastStore, type ToastItem } from '#lib/client/stores/toastStore.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	async function handleAction(toast: ToastItem) {
		const action = toast.action;
		if (!action) return;

		if (action.onClick) {
			action.onClick();
		}
		if (action.href) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(action.href);
		}
		toastStore.dismiss(toast.id);
	}
</script>

{#if toastStore.items.length > 0}
	<div class="toast-container" aria-live="polite" aria-atomic="false">
		{#each toastStore.items as toast (toast.id)}
			<div
				class="toast-card toast-{toast.variant}"
				role={toast.variant === 'error' ? 'alert' : 'status'}
				transition:fly={{ y: 16, duration: 180 }}
			>
				<div class="toast-row">
					{#if toast.variant === 'progress'}
						<span class="toast-spinner" aria-hidden="true"></span>
					{/if}

					<div class="toast-body">
						<div class="toast-message">{toast.message}</div>
						{#if toast.detail}
							<div class="toast-detail">{toast.detail}</div>
						{/if}
					</div>

					<div class="toast-controls">
						{#if toast.action}
							<button type="button" class="toast-action-btn" onclick={() => handleAction(toast)}>
								{toast.action.label}
							</button>
						{/if}

						{#if toast.dismissible}
							<button
								type="button"
								class="toast-close-btn"
								aria-label={t('common.actions.closeNotification')}
								onclick={() => toastStore.dismiss(toast.id)}
							>
								<Icon name="action.close" size={14} />
							</button>
						{/if}
					</div>
				</div>

				{#if toast.variant === 'progress'}
					<div class="toast-progress-track">
						{#if typeof toast.progress === 'number'}
							<div
								class="toast-progress-fill"
								style="width: {Math.min(100, Math.max(0, toast.progress))}%"
							></div>
						{:else}
							<div class="toast-progress-fill indeterminate"></div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	.toast-container {
		position: fixed;
		left: 50%;
		bottom: calc(74px + env(safe-area-inset-bottom, 0px));
		transform: translateX(-50%);
		width: calc(100% - 24px);
		max-width: 440px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		z-index: var(--z-toast);
		pointer-events: none;
	}

	.toast-card {
		pointer-events: auto;
		background: var(--bg-inverted);
		color: var(--text-on-inverted);
		border-radius: var(--radius-lg);
		padding: 12px 14px;
		box-shadow: var(--shadow-lg);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.toast-card.toast-success {
		background: #065f46;
	}

	.toast-card.toast-error {
		background: #991b1b;
	}

	.toast-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.toast-spinner {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		border: 2px solid rgba(255, 255, 255, 0.3);
		border-top-color: #ffffff;
		flex-shrink: 0;
		animation: toast-spin 0.8s linear infinite;
	}

	@keyframes toast-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.toast-body {
		flex: 1;
		min-width: 0;
	}

	.toast-message {
		font-size: 0.9rem;
		font-weight: 600;
		line-height: 1.3;
	}

	.toast-detail {
		font-size: 0.78rem;
		opacity: 0.85;
		margin-top: 2px;
		line-height: 1.3;
	}

	.toast-controls {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.toast-action-btn {
		background: var(--bg-surface);
		color: var(--text-primary);
		border: none;
		border-radius: var(--radius-md);
		padding: 6px 12px;
		font-size: 0.82rem;
		font-weight: 700;
		cursor: pointer;
	}

	.toast-action-btn:hover {
		opacity: 0.92;
	}

	.toast-close-btn {
		background: rgba(255, 255, 255, 0.14);
		color: var(--text-on-accent);
		border: none;
		border-radius: 7px;
		width: 26px;
		height: 26px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.toast-close-btn:hover {
		background: rgba(255, 255, 255, 0.24);
	}

	.toast-progress-track {
		width: 100%;
		height: 4px;
		border-radius: var(--radius-full);
		background: rgba(255, 255, 255, 0.2);
		overflow: hidden;
	}

	.toast-progress-fill {
		height: 100%;
		background: var(--primary);
		border-radius: var(--radius-full);
		transition: width 0.2s ease;
	}

	.toast-progress-fill.indeterminate {
		width: 40%;
		animation: toast-indeterminate 1.2s ease-in-out infinite;
	}

	@keyframes toast-indeterminate {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(300%);
		}
	}
</style>
