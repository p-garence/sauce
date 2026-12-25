<script lang="ts">
	/**
	 * @component PostTagsEditor
	 * @domain post
	 * @description Section d'édition des tags partagée entre la création (/publier) et la modification (/modifier_post/[id]).
	 */

	import Icon from '#lib/components/ui/Icon.svelte';
	import TrendingTagsBar from '#lib/components/post/TrendingTagsBar.svelte';
	import { parseTagTokens } from '#lib/client/stores/postEditor.svelte.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { TrendingTagItem } from '#lib/types/index.ts';

	interface Props {
		customTags: string[];
		removedTags: string[];
		activeTags: string[];
		trendingTags?: TrendingTagItem[];
		onChange?: () => void;
	}

	let {
		customTags = $bindable([]),
		removedTags = $bindable([]),
		activeTags,
		trendingTags,
		onChange
	}: Props = $props();

	let tagInputValue = $state('');

	function addCustomTag(rawInput: string) {
		const tokens = parseTagTokens(rawInput);
		if (tokens.length === 0) return;

		for (const token of tokens) {
			removedTags = removedTags.filter((t) => t !== token);
			if (!customTags.includes(token)) {
				customTags = [...customTags, token];
			}
		}
		tagInputValue = '';
		onChange?.();
	}

	function removeTag(tagName: string) {
		customTags = customTags.filter((t) => t !== tagName);
		if (!removedTags.includes(tagName)) {
			removedTags = [...removedTags, tagName];
		}
		onChange?.();
	}

	function handleTagKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
			e.preventDefault();
			addCustomTag(tagInputValue);
		}
	}
</script>

<div class="tags-section">
	<div class="tags-section-header">
		<span class="tags-icon"><Icon name="status.tag" size={16} /></span>
		<span class="tags-title">{t('publish.tags.title')}</span>
	</div>

	<div class="tag-input-row">
		<input
			type="text"
			class="tag-input"
			placeholder={t('publish.tags.placeholder')}
			bind:value={tagInputValue}
			onkeydown={handleTagKeydown}
		/>
		<button
			type="button"
			class="btn-add-tag"
			onclick={() => addCustomTag(tagInputValue)}
			disabled={!tagInputValue.trim()}
		>
			{t('publish.tags.add')}
		</button>
	</div>

	{#if activeTags.length > 0}
		<div class="active-tags-list">
			{#each activeTags as tag (tag)}
				<span class="active-tag-chip">
					#{tag}
					<button
						type="button"
						class="btn-remove-tag"
						onclick={() => removeTag(tag)}
						aria-label={t('publish.tags.removeAria', { tag })}
					>
						✕
					</button>
				</span>
			{/each}
		</div>
	{/if}

	<TrendingTagsBar
		tags={trendingTags}
		onTagClick={(t: string) => addCustomTag(t)}
		selectedTags={activeTags}
	/>
</div>

<style>
	.tags-section {
		padding: var(--space-4, 16px);
		border-bottom: 1px solid var(--border-color);
	}
	.tags-section-header {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 10px;
	}
	.tags-title {
		font-weight: 600;
		font-size: 0.95rem;
		color: var(--text-secondary);
	}
	.tags-icon {
		color: var(--accent-hover);
		display: flex;
		align-items: center;
	}
	.tag-input-row {
		display: flex;
		gap: 8px;
		margin-bottom: 10px;
	}
	.tag-input {
		flex: 1;
		padding: 8px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--bg-surface);
		color: var(--text-primary);
		font-size: 0.9rem;
		outline: none;
	}
	.tag-input:focus {
		border-color: var(--accent-hover);
	}
	.btn-add-tag {
		padding: 8px 16px;
		background: var(--accent-hover);
		color: var(--text-on-accent);
		border: none;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s;
		white-space: nowrap;
	}
	.btn-add-tag:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.btn-add-tag:not(:disabled):hover {
		background: var(--accent-hover);
	}
	.active-tags-list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 4px 0 10px 0;
	}
	.active-tag-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 10px;
		border-radius: 14px;
		background: var(--accent-soft);
		color: var(--accent-text);
		font-size: 0.85rem;
		font-weight: 600;
	}
	.btn-remove-tag {
		background: none;
		border: none;
		color: var(--accent-hover);
		font-size: 0.75rem;
		cursor: pointer;
		padding: 0 2px;
		line-height: 1;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.btn-remove-tag:hover {
		color: var(--danger);
	}
</style>
