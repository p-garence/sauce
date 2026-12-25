<!--
  @component FeedTagsSection
  @domain settings/feeds
  @description Sous-formulaire de filtrage par tags (mode inclusion/exclusion, saisie rapide et suggestions tendances).
  @responsibilities
    - Choisir le mode de filtre par tags (`all`, `include`, `exclude`)
    - Gérer l'ajout et la suppression de tags ainsi que la sélection rapide depuis `TrendingTagsBar`
-->
<script lang="ts">
	import TrendingTagsBar from '#lib/components/post/TrendingTagsBar.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		idPrefix: string;
		tagFilterMode: 'all' | 'include' | 'exclude';
		tags: string[];
		trendingTags?: { name: string; count?: number }[];
		onChangeMode: (mode: 'all' | 'include' | 'exclude') => void;
		onChangeTags: (tags: string[]) => void;
	}

	let {
		idPrefix,
		tagFilterMode,
		tags,
		trendingTags = [],
		onChangeMode,
		onChangeTags
	}: Props = $props();

	let tagInput = $state('');

	function addTag(raw: string) {
		if (!raw.trim()) return;
		const tokens = raw
			.split(/[\s,]+/)
			.map((t) => t.trim().toLowerCase().replace(/^#+/, '').slice(0, 50))
			.filter((t) => t.length > 0);

		let next = [...tags];
		for (const token of tokens) {
			if (!next.includes(token)) {
				next = [...next, token];
			}
		}
		onChangeTags(next);
		tagInput = '';
	}

	function removeTag(tagToRemove: string) {
		onChangeTags(tags.filter((t) => t !== tagToRemove));
	}

	function toggleTag(tagName: string) {
		const normalized = tagName.trim().toLowerCase().replace(/^#+/, '');
		if (tags.includes(normalized)) {
			removeTag(normalized);
		} else {
			addTag(normalized);
		}
	}

	function handleTagKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
			e.preventDefault();
			addTag(tagInput);
		}
	}
</script>

<div class="input-group">
	<label for={`${idPrefix}_tag_filter_mode`}>{t('settings.feeds.tagsFilterLabel')}</label>
	<select
		id={`${idPrefix}_tag_filter_mode`}
		name="tagFilterMode"
		value={tagFilterMode}
		onchange={(e: Event) =>
			onChangeMode((e.currentTarget as HTMLSelectElement).value as 'all' | 'include' | 'exclude')}
	>
		<option value="all">{t('settings.feeds.tagsFilterAll')}</option>
		<option value="include">{t('settings.feeds.tagsFilterInclude')}</option>
		<option value="exclude">{t('settings.feeds.tagsFilterExclude')}</option>
	</select>
</div>

{#if tagFilterMode !== 'all'}
	<div class="input-group">
		<label for={`${idPrefix}_tag_input`}>
			{tagFilterMode === 'include'
				? t('settings.feeds.tagsTargetInclude')
				: t('settings.feeds.tagsTargetExclude')}
		</label>
		<span class="input-hint">
			{t('settings.feeds.tagsInputHint')}
		</span>

		<div class="tag-input-row">
			<input
				id={`${idPrefix}_tag_input`}
				type="text"
				class="tag-input"
				placeholder=""
				bind:value={tagInput}
				onkeydown={handleTagKeydown}
			/>
			<button
				type="button"
				class="btn-add-tag"
				onclick={() => addTag(tagInput)}
				disabled={!tagInput.trim()}
			>
				{t('settings.feeds.tagsAddButton')}
			</button>
		</div>

		{#if tags.length > 0}
			<div class="active-tags-list">
				{#each tags as tag (tag)}
					<span class="active-tag-chip">
						#{tag}
						<button
							type="button"
							class="btn-remove-tag"
							onclick={() => removeTag(tag)}
							aria-label={t('settings.feeds.tagsRemoveAria', { tag })}
						>
							✕
						</button>
					</span>
				{/each}
			</div>
		{/if}

		{#if trendingTags.length > 0}
			<TrendingTagsBar tags={trendingTags} selectedTags={tags} onTagClick={toggleTag} />
		{/if}
	</div>
{/if}

<style>
	.input-group label {
		display: block;
		margin-bottom: 6px;
		font-weight: bold;
		font-size: 0.9rem;
		color: var(--text-primary);
	}
	.input-group select {
		width: 100%;
		padding: 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 1rem;
		background: var(--bg-surface);
	}
	.input-hint {
		font-size: 0.8rem;
		color: var(--text-muted);
		margin-top: 4px;
		display: block;
	}
	.tag-input-row {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.tag-input {
		flex: 1;
		padding: 9px 14px;
		border: 1px solid var(--border-strong);
		border-radius: 20px;
		font-size: 0.9rem;
		background: var(--bg-surface);
		outline: none;
		transition: border-color 0.15s;
	}
	.tag-input:focus {
		border-color: var(--primary);
	}
	.btn-add-tag {
		padding: 9px 16px;
		background: var(--primary);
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
		padding: 6px 0;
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
