<!--
  @component LoadMoreFooter
  @domain ui
  @description Pied de liste avec bouton « Afficher plus » pour pagination par curseur et message de fin de liste.
-->
<script lang="ts">
	import { t } from '#lib/i18n/index.ts';
	let {
		hasMore,
		loading = false,
		loadedCount,
		totalCount,
		itemLabel,
		allLoadedText,
		onLoadMore
	}: {
		hasMore: boolean;
		loading?: boolean;
		loadedCount: number;
		totalCount: number;
		itemLabel?: string;
		allLoadedText?: string;
		onLoadMore: () => void;
	} = $props();
</script>

<div class="pagination-footer">
	{#if hasMore}
		<button type="button" class="btn-load-more" onclick={onLoadMore} disabled={loading}>
			{loading
				? t('common.actions.loadingInProgress')
				: t('common.pagination.loadMore', {
						items: itemLabel ?? t('common.pagination.defaultItems'),
						loaded: loadedCount,
						total: totalCount
					})}
		</button>
	{:else}
		<p class="all-loaded">
			{allLoadedText ||
				t('common.pagination.allLoaded', {
					items: itemLabel ?? t('common.pagination.defaultItems'),
					loaded: loadedCount
				})}
		</p>
	{/if}
</div>

<style>
	.pagination-footer {
		display: flex;
		justify-content: center;
		padding: 24px 0 12px;
	}

	.btn-load-more {
		background: var(--bg-surface);
		color: var(--text-heading);
		border: 1px solid var(--border-strong);
		padding: 10px 24px;
		border-radius: 24px;
		font-weight: 600;
		font-size: 0.9rem;
		cursor: pointer;
		box-shadow: var(--shadow-xs);
		transition: all 0.15s ease;
	}

	.btn-load-more:hover:not(:disabled) {
		background: var(--bg-page);
		border-color: var(--text-faint);
	}

	.btn-load-more:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.all-loaded {
		color: var(--text-faint);
		font-size: 0.85rem;
		margin: 0;
	}
</style>
