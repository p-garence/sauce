<script lang="ts">
	import { resolve } from '$app/paths';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { formatBytes } from '#lib/utils/format.ts';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { UserMediaMessageItem } from '#lib/types/index.ts';

	/**
	 * Propriétés du composant ChatFilesMediaCard
	 */
	interface Props {
		/** Liste des fichiers multimédias de discussion */
		chatFiles: UserMediaMessageItem[];
		/** Identifiant du message dont la pièce jointe est en cours de suppression */
		deletingMessageId: string | null;
		/** Callback déclenché pour supprimer un fichier de messagerie */
		onDeleteChatFile: (messageId: string) => Promise<void> | void;
	}

	let { chatFiles, deletingMessageId, onDeleteChatFile }: Props = $props();

	let chatFileFilter = $state<'all' | 'image' | 'video' | 'file' | 'audio'>('all');
	let chatFileSortBy = $state<'date_desc' | 'date_asc' | 'size_desc' | 'size_asc'>('date_desc');
	let chatFilesLimit = $state(4);

	function formatDate(d: Date | string): string {
		return formatFullDate(d);
	}

	const filteredChatFiles = $derived.by(() => {
		let list = [...chatFiles];
		if (chatFileFilter !== 'all') {
			list = list.filter((m) => m.mediaType === chatFileFilter);
		}

		if (chatFileSortBy === 'size_desc') {
			return list.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes);
		} else if (chatFileSortBy === 'size_asc') {
			return list.sort((a, b) => a.totalSizeBytes - b.totalSizeBytes);
		} else if (chatFileSortBy === 'date_desc') {
			return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
		} else if (chatFileSortBy === 'date_asc') {
			return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
		}
		return list;
	});

	const visibleChatFiles = $derived(filteredChatFiles.slice(0, chatFilesLimit));
</script>

<!--
  @component ChatFilesMediaCard
  @domain settings/media
  @description Carte de gestion des fichiers partagés dans la messagerie avec filtrage par type et suppression.
  @responsibilities
    - Filtrer les fichiers de messagerie par catégorie (tous, photos, vidéos, fichiers, vocaux)
    - Trier par date d'envoi ou taille
    - Permettre le téléchargement ou l'accès direct au salon de discussion
    - Proposer la suppression définitive des pièces jointes
-->

<SettingsCard
	title={t('settings.media.chatFilesTitle')}
	description={t('settings.media.chatFilesDesc')}
>
	<div class="posts-controls">
		<div class="stories-tabs">
			<button
				type="button"
				class={['filter-chip', { active: chatFileFilter === 'all' }]}
				onclick={() => (chatFileFilter = 'all')}
			>
				{t('settings.media.chatTabAll', { count: chatFiles.length })}
			</button>

			<button
				type="button"
				class={['filter-chip', { active: chatFileFilter === 'image' }]}
				onclick={() => (chatFileFilter = 'image')}
			>
				<Icon name="media.image" size={13} />
				{t('settings.media.chatTabPhotos', {
					count: chatFiles.filter((m) => m.mediaType === 'image').length
				})}
			</button>
			<button
				type="button"
				class={['filter-chip', { active: chatFileFilter === 'video' }]}
				onclick={() => (chatFileFilter = 'video')}
			>
				<Icon name="media.video" size={13} />
				{t('settings.media.chatTabVideos', {
					count: chatFiles.filter((m) => m.mediaType === 'video').length
				})}
			</button>
			<button
				type="button"
				class={['filter-chip', { active: chatFileFilter === 'file' }]}
				onclick={() => (chatFileFilter = 'file')}
			>
				<Icon name="action.attachment" size={13} />
				{t('settings.media.chatTabFiles', {
					count: chatFiles.filter((m) => m.mediaType === 'file').length
				})}
			</button>
			<button
				type="button"
				class={['filter-chip', { active: chatFileFilter === 'audio' }]}
				onclick={() => (chatFileFilter = 'audio')}
			>
				<Icon name="action.mic" size={13} />
				{t('settings.media.chatTabAudio', {
					count: chatFiles.filter((m) => m.mediaType === 'audio').length
				})}
			</button>
		</div>

		<div class="sort-selector">
			<label for="chat-file-sort">{t('settings.media.sortByLabel')}</label>
			<select id="chat-file-sort" bind:value={chatFileSortBy}>
				<option value="date_desc">{t('settings.media.sortDateDesc')}</option>
				<option value="date_asc">{t('settings.media.sortDateAsc')}</option>
				<option value="size_desc">{t('settings.media.sortSizeDesc')}</option>
				<option value="size_asc">{t('settings.media.sortSizeAsc')}</option>
			</select>
		</div>
	</div>

	{#if filteredChatFiles.length === 0}
		<div class="empty-state">
			<p>{t('settings.media.chatFilesEmpty')}</p>
		</div>
	{:else}
		<div class="media-chat-files-list">
			{#each visibleChatFiles as file (file.id)}
				<div class="media-chat-item">
					<div class="chat-item-thumb">
						{#if file.mediaType === 'image'}
							<img
								src={file.mediaUrl}
								alt={file.mediaName || t('settings.media.photoFallback')}
								loading="lazy"
							/>
						{:else if file.mediaType === 'video'}
							<video src={file.mediaUrl} preload="metadata" muted></video>
							<span class="thumb-badge">▶</span>
						{:else if file.mediaType === 'audio'}
							<div class="file-icon-box">
								<Icon name="action.mic" size={22} />
							</div>
						{:else}
							<div class="file-icon-box">
								<Icon name="action.attachment" size={22} />
							</div>
						{/if}
					</div>

					<div class="chat-item-info">
						<div class="chat-item-top">
							<span
								class="chat-item-name"
								title={file.mediaName || t('settings.media.fileFallback')}
							>
								{file.mediaName || t('settings.media.fileFallback')}
							</span>
							<span class="chat-item-size">{formatBytes(file.totalSizeBytes)}</span>
						</div>
						<div class="chat-item-sub">
							<span class="chat-item-conv">
								{t('settings.media.chatConversationPrefix')} <strong>{file.chatTitle}</strong>
							</span>
							<span class="chat-item-date">{formatDate(file.createdAt)}</span>
						</div>
						{#if file.content}
							<p class="chat-item-caption">« {file.content} »</p>
						{/if}
					</div>

					<div class="chat-item-actions">
						<a
							href={file.mediaUrl}
							target="_blank"
							rel="noopener noreferrer external"
							download={file.mediaName || undefined}
							class="btn-chat-action btn-chat-view"
							title={t('settings.media.chatDownloadTitle')}
						>
							<Icon name="action.attachment" size={15} />
						</a>
						<a
							href={resolve(`chat/${file.chatId}`)}
							class="btn-chat-action btn-chat-goto"
							title={t('settings.media.chatGoToTitle')}
						>
							{t('settings.media.chatGoToButton')}
						</a>
						<button
							type="button"
							class="btn-chat-action btn-chat-delete"
							disabled={deletingMessageId === file.id}
							onclick={() => onDeleteChatFile(file.id)}
							title={t('settings.media.deletePermanentTitle')}
						>
							{#if deletingMessageId === file.id}
								...
							{:else}
								{t('settings.media.deleteButton')}
							{/if}
						</button>
					</div>
				</div>
			{/each}
		</div>

		{#if filteredChatFiles.length > chatFilesLimit}
			<div class="pagination-footer">
				<button type="button" class="btn-show-more" onclick={() => (chatFilesLimit += 4)}>
					{t('settings.media.showMore', { count: filteredChatFiles.length - chatFilesLimit })}
				</button>
			</div>
		{:else if chatFilesLimit > 4 && filteredChatFiles.length > 4}
			<div class="pagination-footer">
				<button type="button" class="btn-show-less" onclick={() => (chatFilesLimit = 4)}>
					{t('settings.media.showLess')}
				</button>
			</div>
		{/if}
	{/if}
</SettingsCard>

<style>
	.media-chat-files-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.media-chat-item {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px;
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		transition: background-color 0.15s;
	}

	.media-chat-item:hover {
		background: var(--bg-subtle);
	}

	.chat-item-thumb {
		position: relative;
		width: 52px;
		height: 52px;
		border-radius: var(--radius-md);
		overflow: hidden;
		flex-shrink: 0;
		background: var(--bg-hover);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.chat-item-thumb img,
	.chat-item-thumb video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.thumb-badge {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(0, 0, 0, 0.35);
		color: var(--text-on-accent);
		font-size: 0.8rem;
	}

	.file-icon-box {
		color: var(--text-muted);
	}

	.chat-item-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.chat-item-top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
	}

	.chat-item-name {
		font-weight: 600;
		font-size: 0.92rem;
		color: var(--text-heading);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.chat-item-size {
		font-size: 0.78rem;
		color: var(--text-muted);
		font-weight: 500;
		flex-shrink: 0;
	}

	.chat-item-sub {
		display: flex;
		justify-content: space-between;
		font-size: 0.76rem;
		color: var(--text-muted);
		gap: 8px;
	}

	.chat-item-conv {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.chat-item-date {
		flex-shrink: 0;
	}

	.chat-item-caption {
		margin: 2px 0 0 0;
		font-size: 0.8rem;
		color: var(--text-secondary);
		font-style: italic;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.chat-item-actions {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.btn-chat-action {
		padding: 6px 10px;
		border-radius: var(--radius-md);
		font-size: 0.78rem;
		font-weight: 500;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		border: 1px solid transparent;
		transition: all 0.15s;
	}

	.btn-chat-view {
		background: var(--bg-surface);
		border-color: var(--border-strong);
		color: var(--text-secondary);
	}

	.btn-chat-view:hover {
		background: var(--bg-subtle);
		color: var(--accent);
	}

	.btn-chat-goto {
		background: var(--bg-surface);
		border-color: var(--border-strong);
		color: var(--text-secondary);
	}

	.btn-chat-goto:hover {
		background: var(--bg-subtle);
		color: var(--accent);
	}

	.btn-chat-delete {
		background: var(--danger-soft);
		border-color: var(--danger-border);
		color: var(--danger-hover);
	}

	.btn-chat-delete:hover:not(:disabled) {
		background: var(--danger-soft);
	}

	.btn-chat-delete:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	@media (max-width: 640px) {
		.media-chat-item {
			flex-wrap: wrap;
		}
		.chat-item-actions {
			width: 100%;
			justify-content: flex-end;
		}
	}
</style>
