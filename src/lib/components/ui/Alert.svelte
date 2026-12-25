<!--
  @component Alert
  @domain ui
  @description Bannière de retour utilisateur accessible (info, succès, avertissement, erreur) avec fermeture optionnelle.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '#lib/i18n/index.ts';

	type AlertVariant = 'info' | 'success' | 'warning' | 'error';

	let {
		variant = 'info',
		compact = false,
		dismissible = false,
		onDismiss,
		class: className = '',
		children
	}: {
		variant?: AlertVariant;
		compact?: boolean;
		dismissible?: boolean;
		onDismiss?: () => void;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<div
	class={['alert', 'alert-' + variant, className, { compact }]}
	role={variant === 'error' ? 'alert' : 'status'}
>
	<div class="alert-body">
		{@render children()}
	</div>
	{#if dismissible && onDismiss}
		<button
			type="button"
			class="alert-close"
			onclick={onDismiss}
			aria-label={t('common.actions.closeMessage')}
		>
			✕
		</button>
	{/if}
</div>

<style>
	.alert {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: 12px 16px;
		border-radius: var(--radius-md);
		border: 1px solid transparent;
		font-size: 0.9rem;
		font-weight: 500;
		line-height: 1.45;
	}

	.alert.compact {
		padding: 8px 12px;
		font-size: 0.82rem;
	}

	.alert-body {
		flex: 1;
		min-width: 0;
	}

	.alert-info {
		background: var(--accent-soft);
		color: var(--accent-text);
		border-color: var(--accent-border);
	}

	.alert-success {
		background: var(--success-soft);
		color: var(--success-text);
		border-color: var(--success-border);
	}

	.alert-warning {
		background: var(--warning-soft);
		color: var(--warning-text);
		border-color: var(--warning-border);
	}

	.alert-error {
		background: var(--danger-soft);
		color: var(--danger-text);
		border-color: var(--danger-border);
	}

	.alert-close {
		background: none;
		border: none;
		color: inherit;
		opacity: 0.7;
		cursor: pointer;
		font-size: 1rem;
		line-height: 1;
		padding: 4px;
		flex-shrink: 0;
	}

	.alert-close:hover {
		opacity: 1;
	}
</style>
