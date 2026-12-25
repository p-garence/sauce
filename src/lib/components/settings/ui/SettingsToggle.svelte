<!--
  @component SettingsToggle
  @domain settings
  @description Ligne de paramètre avec interrupteur booléen (switch).
-->
<script lang="ts">
	let {
		title,
		description = '',
		checked = $bindable(false),
		name = '',
		disabled = false,
		onchange
	}: {
		title: string;
		description?: string;
		checked?: boolean;
		name?: string;
		disabled?: boolean;
		onchange?: (event: Event) => void;
	} = $props();
</script>

<label class={['setting-row', { disabled }]}>
	<div class="setting-text">
		<strong>{title}</strong>
		{#if description}<p>{description}</p>{/if}
	</div>
	<div class="switch">
		<input type="checkbox" bind:checked {name} {disabled} {onchange} />
		<span class="slider"></span>
	</div>
</label>

<style>
	.setting-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 0;
		border-bottom: 1px solid var(--border-subtle);
		cursor: pointer;
		gap: 16px;
		transition: opacity 0.15s ease;
	}
	.setting-row.disabled {
		opacity: 0.55;
		cursor: not-allowed;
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

	.switch {
		position: relative;
		width: 44px;
		height: 24px;
		flex-shrink: 0;
	}
	.switch input {
		opacity: 0;
		width: 0;
		height: 0;
		position: absolute;
	}
	.slider {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background-color: var(--border-strong);
		transition: 0.4s;
		border-radius: 24px;
	}
	.slider:before {
		position: absolute;
		content: '';
		height: 18px;
		width: 18px;
		left: 3px;
		bottom: 3px;
		background-color: var(--bg-surface);
		transition: 0.4s;
		border-radius: 50%;
	}
	input:checked + .slider {
		background-color: var(--accent);
	}
	input:checked + .slider:before {
		transform: translateX(20px);
	}
</style>
