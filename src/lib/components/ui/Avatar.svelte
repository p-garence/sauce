<!--
  @component Avatar
  @domain ui
  @description Avatar circulaire utilisateur avec image ou initiale de repli uniformisée.
-->
<script lang="ts">
	let {
		src = null,
		name = null,
		username = null,
		alt = '',
		size = 40,
		class: className = ''
	}: {
		src?: string | null;
		name?: string | null;
		username?: string | null;
		alt?: string;
		size?: number | string;
		class?: string;
	} = $props();

	let resolvedSize = $derived(typeof size === 'number' ? `${size}px` : size);
	let initial = $derived((name || username || '?').trim().charAt(0).toUpperCase() || '?');
	let resolvedAlt = $derived(alt || name || username || 'Avatar');
</script>

{#if src}
	<img
		{src}
		alt={resolvedAlt}
		class="ui-avatar {className}"
		style:--avatar-size={resolvedSize}
		loading="lazy"
	/>
{:else}
	<div
		class="ui-avatar ui-avatar-placeholder {className}"
		style:--avatar-size={resolvedSize}
		aria-hidden={alt ? undefined : 'true'}
	>
		{initial}
	</div>
{/if}

<style>
	.ui-avatar {
		width: var(--avatar-size, 40px);
		height: var(--avatar-size, 40px);
		border-radius: var(--radius-full);
		object-fit: cover;
		flex-shrink: 0;
		display: block;
	}

	.ui-avatar-placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--bg-hover);
		color: var(--text-secondary);
		font-weight: 700;
		font-size: calc(var(--avatar-size, 40px) * 0.42);
		text-transform: uppercase;
		user-select: none;
	}
</style>
