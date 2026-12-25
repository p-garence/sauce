<script lang="ts">
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { formatBytes } from '#lib/utils/format.ts';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { UserMediaPostItem } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant PostsMediaCard
	 */
	interface Props {
		/** Liste des publications contenant des médias */
		posts: UserMediaPostItem[];
		/** Identifiant de la publication en cours de suppression, ou null */
		deletingId: string | null;
		/** Callback déclenché pour supprimer une publication */
		onDelete: (postId: string) => Promise<void> | void;
	}

	let { posts, deletingId, onDelete }: Props = $props();

	let sortBy = $state<'size_desc' | 'size_asc' | 'date_desc' | 'date_asc'>('size_desc');
	let postsLimit = $state(4);

	function formatDate(d: Date | string): string {
		return formatFullDate(d);
	}

	const sortedPosts = $derived.by(() => {
		const list = [...posts];
		if (sortBy === 'size_desc') {
			return list.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes);
		} else if (sortBy === 'size_asc') {
			return list.sort((a, b) => a.totalSizeBytes - b.totalSizeBytes);
		} else if (sortBy === 'date_desc') {
			return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
		} else if (sortBy === 'date_asc') {
			return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
		}
		return list;
	});

	const visiblePosts = $derived(sortedPosts.slice(0, postsLimit));
</script>

<!--
  @component PostsMediaCard
  @domain settings/media
  @description Carte de gestion des publications contenant des médias avec tri et suppression.
  @responsibilities
    - Lister les publications avec médias actifs
    - Permettre le tri par taille (croissante/décroissante) ou date
    - Permettre la pagination dynamique locale (Afficher plus / Réduire)
    - Proposer la suppression ciblée et le lien vers l'édition
-->

<SettingsCard title={t('settings.media.postsTitle')} description={t('settings.media.postsDesc')}>
	<div class="posts-controls">
		<span class="posts-count">
			<strong>{sortedPosts.length}</strong>
			{t('settings.media.postsCountSuffix')}
		</span>

		<div class="sort-selector">
			<label for="media-sort">{t('settings.media.sortByLabel')}</label>
			<select id="media-sort" bind:value={sortBy}>
				<option value="size_desc">{t('settings.media.sortSizeDesc')}</option>
				<option value="size_asc">{t('settings.media.sortSizeAsc')}</option>
				<option value="date_desc">{t('settings.media.sortDateDesc')}</option>
				<option value="date_asc">{t('settings.media.sortDateAsc')}</option>
			</select>
		</div>
	</div>

	{#if sortedPosts.length === 0}
		<div class="empty-state">
			<p>{t('settings.media.postsEmpty')}</p>
		</div>
	{:else}
		<div class="media-posts-list">
			{#each visiblePosts as post (post.id)}
				<div class="media-post-item">
					<div class="post-preview">
						{#if post.thumbnail}
							{#if post.postType === 'video' || post.thumbnail.endsWith('.mp4')}
								<div class="video-thumbnail">
									<span class="video-badge">{t('settings.media.videoBadge')}</span>
								</div>
							{:else}
								<img
									src={post.thumbnail}
									alt={t('settings.media.postPreviewAlt')}
									class="post-thumb-img"
								/>
							{/if}
						{:else}
							<div class="no-thumb">
								<Icon name="media.image" size={20} />
							</div>
						{/if}
					</div>

					<div class="post-details">
						<p class="post-caption">
							{#if post.content}
								{post.content.length > 90 ? post.content.slice(0, 90) + '...' : post.content}
							{:else}
								<em class="no-text">{t('settings.media.postNoText')}</em>
							{/if}
						</p>

						<div class="post-meta">
							<span class="meta-date">{formatDate(post.createdAt)}</span>
							<span class="meta-dot">•</span>
							<span class="meta-count">
								{t('settings.media.postMediaCount', { count: post.mediaCount })}
							</span>
							<span class="meta-dot">•</span>
							<span class="meta-size">{formatBytes(post.totalSizeBytes)}</span>
						</div>
					</div>

					<div class="post-actions">
						<a
							href={resolve(`modifier_post/${post.id}`)}
							class="btn-action btn-edit"
							title={t('settings.media.editPostTitle')}
						>
							{t('settings.media.editButton')}
						</a>

						<button
							type="button"
							class="btn-action btn-delete"
							disabled={deletingId === post.id}
							onclick={() => onDelete(post.id)}
							title={t('settings.media.deletePermanentTitle')}
						>
							{#if deletingId === post.id}
								...
							{:else}
								{t('settings.media.deleteButton')}
							{/if}
						</button>
					</div>
				</div>
			{/each}
		</div>

		{#if sortedPosts.length > postsLimit}
			<div class="pagination-footer">
				<button type="button" class="btn-show-more" onclick={() => (postsLimit += 4)}>
					{t('settings.media.showMore', { count: sortedPosts.length - postsLimit })}
				</button>
			</div>
		{:else if postsLimit > 4 && sortedPosts.length > 4}
			<div class="pagination-footer">
				<button type="button" class="btn-show-less" onclick={() => (postsLimit = 4)}>
					{t('settings.media.showLess')}
				</button>
			</div>
		{/if}
	{/if}
</SettingsCard>

<style>
	.posts-count {
		font-size: 0.9rem;
		color: var(--text-secondary);
	}

	.media-posts-list {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.media-post-item {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px;
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		transition: background-color 0.15s ease;
	}

	.media-post-item:hover {
		background: var(--bg-subtle);
	}

	.post-preview {
		width: 56px;
		height: 56px;
		flex-shrink: 0;
		border-radius: var(--radius-xs);
		overflow: hidden;
		background: var(--border-default);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.post-thumb-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.video-thumbnail {
		width: 100%;
		height: 100%;
		background: #1f2937;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.video-badge {
		color: var(--text-on-accent);
		font-size: 0.65rem;
		font-weight: 600;
	}

	.no-thumb {
		font-size: 1.5rem;
	}

	.post-details {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.post-caption {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-heading);
		word-break: break-word;
	}

	.no-text {
		color: var(--text-faint);
	}

	.post-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8rem;
		color: var(--text-muted);
		flex-wrap: wrap;
	}

	.post-actions {
		display: flex;
		gap: 8px;
		flex-shrink: 0;
	}

	@media (max-width: 640px) {
		.media-post-item {
			flex-direction: column;
			align-items: flex-start;
		}

		.post-actions {
			width: 100%;
			justify-content: flex-end;
		}
	}
</style>
