<!--
  @component AlgoParamsFields
  @domain settings/algorithms
  @description Rendu déclaratif des champs de paramétrage d'un algorithme de recommandation (`range`, `select`, `boolean`) à partir de son `paramsSchema`.
  @responsibilities
    - Afficher chaque curseur numérique, liste déroulante ou case à cocher avec son libellé et sa description
    - Notifier le parent à chaque modification en conservant un dictionnaire typé `RecoParamsRecord`
-->
<script lang="ts">
	import type {
		RecoAlgorithmParamField,
		RecoParamValue,
		RecoParamsRecord
	} from '#lib/types/index.ts';

	interface Props {
		paramsSchema: RecoAlgorithmParamField[];
		values: RecoParamsRecord;
		idPrefix: string;
		onChange: (next: RecoParamsRecord) => void;
	}

	let { paramsSchema, values, idPrefix, onChange }: Props = $props();

	function setFieldValue(key: string, val: RecoParamValue) {
		onChange({
			...values,
			[key]: val
		});
	}

	function resolveRangeValue(field: Extract<RecoAlgorithmParamField, { type: 'range' }>): number {
		const raw = values[field.key];
		if (typeof raw === 'number' && Number.isFinite(raw)) {
			return Math.min(field.max, Math.max(field.min, raw));
		}
		return field.default;
	}

	function resolveSelectValue(field: Extract<RecoAlgorithmParamField, { type: 'select' }>): string {
		const raw = values[field.key];
		if (typeof raw === 'string' && field.options.some((o) => o.value === raw)) {
			return raw;
		}
		return field.default;
	}

	function resolveBooleanValue(
		field: Extract<RecoAlgorithmParamField, { type: 'boolean' }>
	): boolean {
		const raw = values[field.key];
		if (typeof raw === 'boolean') return raw;
		return field.default;
	}

	function formatRangeDisplay(
		field: Extract<RecoAlgorithmParamField, { type: 'range' }>,
		val: number
	): string {
		if (field.min >= 0 && field.max <= 1 && field.step <= 0.1) {
			return `${Math.round(val * 100)} %`;
		}
		return Number.isInteger(field.step) ? String(Math.round(val)) : val.toFixed(2);
	}
</script>

{#if paramsSchema.length > 0}
	<div class="algo-params-grid">
		{#each paramsSchema as field (field.key)}
			{const inputId = $derived(`${idPrefix}_${field.key}`)}
			{#if field.type === 'range'}
				{const val = $derived(resolveRangeValue(field))}
				<div class="param-item">
					<div class="param-header">
						<label for={inputId} class="param-label">{field.label}</label>
						<span class="param-value-pill">{formatRangeDisplay(field, val)}</span>
					</div>
					<input
						id={inputId}
						type="range"
						min={field.min}
						max={field.max}
						step={field.step}
						value={val}
						class="param-slider"
						oninput={(e: Event) => {
							const num = Number((e.currentTarget as HTMLInputElement).value);
							if (Number.isFinite(num)) setFieldValue(field.key, num);
						}}
					/>
					{#if field.description}
						<span class="param-desc">{field.description}</span>
					{/if}
				</div>
			{:else if field.type === 'select'}
				{const val = $derived(resolveSelectValue(field))}
				<div class="param-item">
					<label for={inputId} class="param-label">{field.label}</label>
					<select
						id={inputId}
						class="param-select"
						value={val}
						onchange={(e: Event) => {
							setFieldValue(field.key, (e.currentTarget as HTMLSelectElement).value);
						}}
					>
						{#each field.options as opt (opt.value)}
							<option value={opt.value}>{opt.label}</option>
						{/each}
					</select>
					{#if field.description}
						<span class="param-desc">{field.description}</span>
					{/if}
				</div>
			{:else if field.type === 'boolean'}
				{const val = $derived(resolveBooleanValue(field))}
				<div class="param-item param-bool">
					<label for={inputId} class="bool-row">
						<input
							id={inputId}
							type="checkbox"
							checked={val}
							onchange={(e: Event) => {
								setFieldValue(field.key, (e.currentTarget as HTMLInputElement).checked);
							}}
						/>
						<span class="param-label">{field.label}</span>
					</label>
					{#if field.description}
						<span class="param-desc">{field.description}</span>
					{/if}
				</div>
			{/if}
		{/each}
	</div>
{/if}

<style>
	.algo-params-grid {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.param-item {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 12px;
		background: var(--bg-page);
		border: 1px solid var(--border-subtle);
		border-radius: 10px;
	}

	.param-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.param-label {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.param-value-pill {
		font-size: 0.78rem;
		font-weight: 700;
		padding: 2px 8px;
		border-radius: var(--radius-full);
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.param-slider {
		width: 100%;
		accent-color: var(--accent);
		cursor: pointer;
	}

	.param-select {
		width: 100%;
		padding: 8px 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.bool-row {
		display: flex;
		align-items: center;
		gap: 8px;
		cursor: pointer;
	}

	.param-desc {
		font-size: 0.8rem;
		color: var(--text-muted);
		line-height: 1.4;
	}
</style>
