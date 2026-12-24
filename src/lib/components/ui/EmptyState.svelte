<!--
  @component EmptyState
  @domain ui
  @description Bloc centré affiché lorsqu'une liste ou vue ne contient aucun élément.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { IconId } from '#lib/icons/types.ts';

	let {
		icon,
		iconSize = 32,
		title,
		message,
		compact = false,
		class: className = '',
		children
	}: {
		icon?: IconId;
		iconSize?: number;
		title?: string;
		message?: string;
		compact?: boolean;
		class?: string;
		children?: Snippet;
	} = $props();
</script>

<div class={['empty-state', className, { compact }]}>
	{#if icon}
		<span class="empty-icon" aria-hidden="true">
			<Icon name={icon} size={iconSize} />
		</span>
	{/if}
	{#if title}
		<p class="empty-title">{title}</p>
	{/if}
	{#if message}
		<p class="empty-message">{message}</p>
	{/if}
	{#if children}
		<div class="empty-actions">
			{@render children()}
		</div>
	{/if}
</div>

<style>
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		color: var(--text-muted);
		padding: 56px 16px;
		gap: 8px;
	}

	.empty-state.compact {
		padding: 32px 16px;
	}

	.empty-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-faint);
		margin-bottom: 4px;
	}

	.empty-title {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-heading);
	}

	.empty-message {
		margin: 0;
		font-size: 0.92rem;
		color: var(--text-muted);
		max-width: 420px;
		line-height: 1.45;
	}

	.empty-actions {
		margin-top: 8px;
	}
</style>
