<!--
  @component SearchInput
  @domain ui
  @description Champ de recherche réutilisable avec icône loupe et bouton d'effacement.
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	let {
		value = $bindable(''),
		placeholder,
		isLoading = false,
		oninput,
		onclear
	}: {
		value?: string;
		placeholder?: string;
		isLoading?: boolean;
		oninput?: (e: Event) => void;
		onclear?: () => void;
	} = $props();

	function handleClear() {
		value = '';
		if (onclear) onclear();
	}
</script>

<div class="search-input-wrapper">
	<span class="search-icon" aria-hidden="true"><Icon name="action.search" size={16} /></span>
	<input
		type="text"
		placeholder={placeholder ?? t('common.actions.searchPlaceholder')}
		bind:value
		{oninput}
	/>
	{#if isLoading}
		<span class="loading-spinner" aria-label={t('common.actions.loading')}>
			<Icon name="status.time" size={14} />
		</span>
	{:else if value}
		<button
			class="clear-btn"
			type="button"
			onclick={handleClear}
			aria-label={t('common.actions.clear')}
		>
			<Icon name="action.close" size={14} />
		</button>
	{/if}
</div>

<style>
	.search-input-wrapper {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
	}

	.search-icon {
		position: absolute;
		left: 14px;
		color: var(--text-faint);
		pointer-events: none;
	}

	.loading-spinner {
		position: absolute;
		right: 14px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-faint);
	}

	input {
		width: 100%;
		padding: 12px 40px;
		border: 1px solid var(--border-default);
		border-radius: 24px;
		font-size: 1rem;
		outline: none;
		transition:
			border-color 0.2s,
			box-shadow 0.2s;
		background: var(--bg-page);
	}

	input:focus {
		border-color: var(--accent);
		background: var(--bg-surface);
		box-shadow: var(--shadow-focus);
	}

	.clear-btn {
		position: absolute;
		right: 14px;
		background: none;
		border: none;
		color: var(--text-faint);
		font-size: 1rem;
		cursor: pointer;
		padding: 4px;
		border-radius: 50%;
		line-height: 1;
		transition: color 0.2s;
	}

	.clear-btn:hover {
		color: var(--text-secondary);
	}
</style>
