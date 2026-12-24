<!--
  @component FeedBlendSection
  @domain settings/feeds
  @description Sous-formulaire de configuration d'un flux de fusion (sélection des deux flux sources et dosage du mixage).
  @responsibilities
    - Sélectionner deux flux standards distincts (Flux A et Flux B)
    - Ajuster le ratio de mixage via des presets rapides ou un curseur continu avec barre visuelle
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { UserFeed } from '#lib/types/index.ts';

	interface Props {
		idPrefix: string;
		allFeeds: UserFeed[];
		candidateFeeds: UserFeed[];
		blendFeedAId: string;
		blendFeedBId: string;
		blendRatio: number;
		onChangeFeedA: (id: string) => void;
		onChangeFeedB: (id: string) => void;
		onChangeRatio: (ratio: number) => void;
	}

	let {
		idPrefix,
		allFeeds,
		candidateFeeds,
		blendFeedAId,
		blendFeedBId,
		blendRatio,
		onChangeFeedA,
		onChangeFeedB,
		onChangeRatio
	}: Props = $props();

	const RATIO_PRESETS = [
		{ label: '10 / 90', value: 10 },
		{ label: '30 / 70', value: 30 },
		{ label: '50 / 50', value: 50 },
		{ label: '70 / 30', value: 70 },
		{ label: '90 / 10', value: 90 }
	];

	function getFeedName(id?: string | null): string {
		if (!id) return '';
		return allFeeds.find((f) => f.id === id)?.name || 'Flux';
	}
</script>

<div class="blend-section">
	<div class="blend-header">
		<Icon name="media.carousel" size={16} />
		<span>Configuration du mixage (Fusion)</span>
	</div>

	{#if candidateFeeds.length < 2}
		<div class="blend-warning">
			Vous devez avoir au moins 2 flux standards (non fusionnés) pour pouvoir créer une fusion.
		</div>
	{:else}
		<div class="blend-selectors-grid">
			<div class="blend-selector-item">
				<label for={`${idPrefix}_blend_feed_a`}>Flux A</label>
				<select
					id={`${idPrefix}_blend_feed_a`}
					name="blendFeedAId"
					value={blendFeedAId}
					onchange={(e: Event) => onChangeFeedA((e.currentTarget as HTMLSelectElement).value)}
				>
					{#each candidateFeeds as candidate (candidate.id)}
						<option value={candidate.id} disabled={candidate.id === blendFeedBId}>
							{candidate.name}
						</option>
					{/each}
				</select>
			</div>

			<div class="blend-selector-item">
				<label for={`${idPrefix}_blend_feed_b`}>Flux B</label>
				<select
					id={`${idPrefix}_blend_feed_b`}
					name="blendFeedBId"
					value={blendFeedBId}
					onchange={(e: Event) => onChangeFeedB((e.currentTarget as HTMLSelectElement).value)}
				>
					{#each candidateFeeds as candidate (candidate.id)}
						<option value={candidate.id} disabled={candidate.id === blendFeedAId}>
							{candidate.name}
						</option>
					{/each}
				</select>
			</div>
		</div>

		<div class="blend-ratio-control">
			<div class="blend-ratio-header">
				<span class="ratio-title">Dosage du mix :</span>
				<span class="ratio-indicator">
					{blendRatio}% {getFeedName(blendFeedAId) || 'A'} / {100 - blendRatio}%
					{getFeedName(blendFeedBId) || 'B'}
				</span>
			</div>

			<div class="ratio-presets">
				{#each RATIO_PRESETS as preset (preset.value)}
					<button
						type="button"
						class={['preset-chip', { active: blendRatio === preset.value }]}
						onclick={() => onChangeRatio(preset.value)}
					>
						{preset.label}
					</button>
				{/each}
			</div>

			<input
				type="range"
				name="blendRatio"
				min="10"
				max="90"
				step="5"
				value={blendRatio}
				oninput={(e: Event) => onChangeRatio(Number((e.currentTarget as HTMLInputElement).value))}
				class="ratio-slider"
			/>

			<div class="blend-visual-bar">
				<div class="bar-part bar-a" style="width: {blendRatio}%">{blendRatio}%</div>
				<div class="bar-part bar-b" style="width: {100 - blendRatio}%">{100 - blendRatio}%</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.blend-section {
		background: #faf5ff;
		border: 1px solid #e9d5ff;
		border-radius: 10px;
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.blend-header {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 700;
		font-size: 0.95rem;
		color: #6b21a8;
	}
	.blend-warning {
		background: var(--warning-soft);
		border: 1px solid var(--warning-border);
		color: #92400e;
		padding: 10px;
		border-radius: 8px;
		font-size: 0.85rem;
	}
	.blend-selectors-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	.blend-selector-item label {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin-bottom: 4px;
	}
	.blend-selector-item select {
		width: 100%;
		padding: 10px;
		border: 1px solid var(--border-strong);
		border-radius: 8px;
		font-size: 1rem;
		background: var(--bg-surface);
	}
	.blend-ratio-control {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.blend-ratio-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.85rem;
	}
	.ratio-title {
		font-weight: 600;
		color: var(--text-secondary);
	}
	.ratio-indicator {
		font-weight: 700;
		color: #7e22ce;
	}
	.ratio-presets {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.preset-chip {
		background: var(--bg-surface);
		border: 1px solid #d8b4fe;
		border-radius: 12px;
		padding: 3px 10px;
		font-size: 0.8rem;
		font-weight: 600;
		color: #6b21a8;
		cursor: pointer;
		transition: all 0.15s ease;
	}
	.preset-chip:hover {
		background: #f3e8ff;
	}
	.preset-chip.active {
		background: #9333ea;
		color: white;
		border-color: #9333ea;
	}
	.ratio-slider {
		width: 100%;
		accent-color: #9333ea;
		cursor: pointer;
	}
	.blend-visual-bar {
		display: flex;
		height: 22px;
		border-radius: 11px;
		overflow: hidden;
		background: #e9d5ff;
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.1);
	}
	.bar-part {
		display: flex;
		align-items: center;
		justify-content: center;
		color: white;
		font-size: 0.75rem;
		font-weight: 700;
		transition: width 0.2s ease;
	}
	.bar-a {
		background: #9333ea;
	}
	.bar-b {
		background: var(--accent);
	}
</style>
