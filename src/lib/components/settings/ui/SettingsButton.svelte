<!--
  @component SettingsButton
  @domain settings
  @description Bouton d'action standardisé pour les écrans de paramètres.
-->
<!-- src/lib/components/ui/settings/SettingsButton.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		href = undefined,
		external = false,
		variant = 'primary',
		type = 'button',
		disabled = false,
		onclick = undefined,
		children
	}: {
		href?: string;
		external?: boolean;
		variant?: 'primary' | 'secondary' | 'danger' | 'info';
		type?: 'button' | 'submit' | 'reset';
		disabled?: boolean;
		onclick?: (e: MouseEvent) => void;
		children: Snippet;
	} = $props();
</script>

{#if href}
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		{href}
		class="btn {variant}"
		target={external ? '_blank' : undefined}
		rel={external ? 'noopener noreferrer' : undefined}
	>
		{@render children()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else}
	<button {type} class="btn {variant}" {onclick} {disabled}>{@render children()}</button>
{/if}

<style>
	.btn {
		display: block;
		width: 100%;
		text-align: center;
		padding: 12px;
		border-radius: var(--radius-md);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		border: 1px solid transparent;
		font-size: 1rem;
		transition: all 0.2s ease;
		font-family: inherit;
	}
	.btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
	.primary {
		background: var(--accent);
		color: var(--text-on-accent);
	}
	.primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}
	.secondary {
		background: var(--bg-surface);
		color: var(--text-primary);
		border-color: var(--border-subtle);
	}
	.secondary:hover {
		background: var(--bg-page);
	}
	.danger {
		background: var(--bg-surface);
		color: var(--danger-hover);
		border-color: var(--danger);
	}
	.danger:hover {
		background: var(--danger-soft);
	}
	.info {
		background: var(--info-soft);
		color: var(--accent-text);
		border-color: var(--info-border);
	}
</style>
