<!--
  @component SortSelect
  @domain ui
  @description Sélecteur déroulant de mode de tri des publications.
-->
<script lang="ts">
	import { t } from '#lib/i18n/index.ts';
	let {
		value = $bindable(),
		options = [],
		onChange = undefined,
		ariaLabel
	}: {
		value?: string;
		options?: { value: string; label: string }[];
		onChange?: () => void;
		ariaLabel?: string;
	} = $props();

	function handleNativeChange(e: Event) {
		const target = e.target as HTMLSelectElement;
		value = target.value; // 1. On met à jour la variable liée ($state)
		if (onChange) onChange(); // 2. On déclenche le fetchPosts du parent
	}
</script>

<!-- On utilise {value} au lieu de bind:value pour contrôler manuellement l'ordre -->
<select
	class="sort-select"
	{value}
	onchange={handleNativeChange}
	aria-label={ariaLabel ?? t('common.actions.sortPosts')}
>
	{#each options as opt (opt)}
		<option value={opt.value}>{opt.label}</option>
	{/each}
</select>

<style>
	.sort-select {
		padding: 6px 12px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--border-default);
		background: var(--bg-page);
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-secondary);
		cursor: pointer;
		outline: none;
		transition: border-color 0.2s;
	}
	.sort-select:focus {
		border-color: var(--primary);
		background: var(--bg-surface);
	}
</style>
