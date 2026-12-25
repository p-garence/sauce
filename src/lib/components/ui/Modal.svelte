<!--
  @component Modal
  @domain ui
  @description Boîte de dialogue modale accessible avec fermeture Échap et clic sur l'arrière-plan.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		isOpen = $bindable(false),
		title,
		ariaLabel,
		maxWidth = '520px',
		bodyPadding = '20px',
		showHeader = true,
		onclose,
		header,
		children,
		footer
	}: {
		isOpen: boolean;
		title?: string;
		ariaLabel?: string;
		maxWidth?: string;
		bodyPadding?: string;
		showHeader?: boolean;
		onclose?: () => void;
		header?: Snippet;
		children?: Snippet;
		footer?: Snippet;
	} = $props();

	function handleClose() {
		isOpen = false;
		if (onclose) onclose();
	}

	function handleBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) {
			handleClose();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && isOpen) {
			handleClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isOpen}
	<div class="modal-backdrop" role="presentation" onclick={handleBackdrop}>
		<div
			class="modal-panel"
			style:max-width={maxWidth}
			role="dialog"
			aria-modal="true"
			aria-label={ariaLabel}
			aria-labelledby={!ariaLabel && title && !header ? 'modal-title' : undefined}
		>
			{#if showHeader}
				<header class="modal-header">
					{#if header}
						{@render header()}
					{:else if title}
						<h3 id="modal-title" class="modal-title">{title}</h3>
					{/if}
					<button
						type="button"
						class="modal-close-btn"
						onclick={handleClose}
						aria-label={t('common.actions.close')}
					>
						<Icon name="action.close" size={18} />
					</button>
				</header>
			{/if}

			<div class="modal-body" style:padding={bodyPadding}>
				{#if children}
					{@render children()}
				{/if}
			</div>

			{#if footer}
				<footer class="modal-footer">
					{@render footer()}
				</footer>
			{/if}
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: var(--bg-backdrop);
		backdrop-filter: blur(4px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: var(--z-modal);
		padding: var(--space-4);
	}

	.modal-panel {
		background: var(--bg-surface);
		border-radius: var(--radius-xl);
		width: 100%;
		box-shadow: var(--shadow-lg) 0 8px 10px -6px rgba(0, 0, 0, 0.1);
		display: flex;
		flex-direction: column;
		max-height: 90vh;
		overflow: hidden;
		animation: modal-appear 0.2s cubic-bezier(0.16, 1, 0.3, 1);
	}

	@keyframes modal-appear {
		from {
			opacity: 0;
			transform: scale(0.95);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-5);
		border-bottom: 1px solid var(--bg-subtle);
	}

	.modal-title {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.modal-close-btn {
		background: none;
		border: none;
		font-size: 1.1rem;
		color: var(--text-muted);
		cursor: pointer;
		padding: 4px 8px;
		border-radius: var(--radius-md);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		transition:
			background-color var(--transition-normal),
			color var(--transition-normal);
	}

	.modal-close-btn:hover {
		background: var(--bg-subtle);
		color: var(--text-primary);
	}

	.modal-body {
		overflow-y: auto;
		flex: 1;
	}

	.modal-footer {
		padding: var(--space-3) var(--space-5);
		border-top: 1px solid var(--bg-subtle);
		background: var(--bg-page);
		display: flex;
		justify-content: flex-end;
		gap: var(--space-3);
	}
</style>
