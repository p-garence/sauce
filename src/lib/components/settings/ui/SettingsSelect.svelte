<!--
  @component SettingsSelect
  @domain settings
  @description Ligne de paramètre avec liste déroulante liée.
-->
<!-- src/lib/components/ui/settings/SettingsSelect.svelte -->
<script lang="ts">
	let {
		title,
		description = '',
		value = $bindable(''),
		name = '',
		options = []
	}: {
		title: string;
		description?: string;
		value?: string;
		name?: string;
		options: { value: string; label: string }[];
	} = $props();
</script>

<div class="setting-row">
	<div class="setting-text">
		<strong>{title}</strong>
		{#if description}<p>{description}</p>{/if}
	</div>
	<select bind:value {name} class="custom-select">
		{#each options as opt (opt.value)}
			<option value={opt.value}>{opt.label}</option>
		{/each}
	</select>
</div>

<style>
	.setting-row {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		padding: 12px 0;
		border-bottom: 1px solid var(--border-subtle);
		gap: 8px;
	}
	@media (min-width: 480px) {
		.setting-row {
			flex-direction: row;
			justify-content: space-between;
			align-items: center;
		}
	}
	.setting-row:last-child {
		border-bottom: none;
	}

	.setting-text strong {
		display: block;
		font-size: 0.95rem;
		color: var(--text-primary);
		margin-bottom: 2px;
	}
	.setting-text p {
		font-size: 0.85rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.3;
	}

	.custom-select {
		padding: 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.95rem;
		background: var(--bg-page);
		cursor: pointer;
		flex-shrink: 0;
		min-width: 150px;
	}
	.custom-select:focus {
		outline: 2px solid var(--bg-inverted);
	}
</style>
