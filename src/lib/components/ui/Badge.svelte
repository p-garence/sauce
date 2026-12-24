<!--
  @component Badge
  @domain ui
  @description Étiquette compacte de statut ou de catégorie avec variantes sémantiques.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	type BadgeVariant = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

	let {
		variant = 'neutral',
		pill = true,
		class: className = '',
		children
	}: {
		variant?: BadgeVariant;
		pill?: boolean;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<span class={['badge', `badge-${variant}`, className, { pill }]}>
	{@render children()}
</span>

<style>
	.badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.75rem;
		font-weight: 600;
		padding: 3px 8px;
		border-radius: var(--radius-sm);
		line-height: 1.25;
		white-space: nowrap;
	}

	.badge.pill {
		border-radius: var(--radius-full);
	}

	.badge-neutral {
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.badge-primary {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.badge-success {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.badge-warning {
		background: var(--warning-soft);
		color: var(--warning-text);
	}

	.badge-danger {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
</style>
