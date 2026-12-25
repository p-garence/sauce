<!--
  @component DraftsModal
  @domain post
  @description Modal listant les brouillons serveur de l'utilisateur avec ouverture, gestion de conflit et suppression.
  @responsibilities
  - Afficher la liste des brouillons synchronisés avec miniature, extrait texte, nombre de slides et date.
  - Gérer le cas où l'éditeur contient déjà un post non vide avant d'ouvrir un brouillon.
  - Demander une confirmation avant de supprimer définitivement un brouillon.
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { formatFullDate } from '#lib/dates.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { PostDraftSummary } from '#lib/types/index.ts';

	interface Props {
		open: boolean;
		drafts: PostDraftSummary[];
		activeDraftId: string | null;
		hasCurrentContent: boolean;
		isLoadingList: boolean;
		isBusy: boolean;
		onClose: () => void;
		onSelectDraft: (draftId: string, saveCurrentFirst: boolean) => void;
		onDeleteDraft: (draftId: string) => void;
	}

	let {
		open,
		drafts,
		activeDraftId,
		hasCurrentContent,
		isLoadingList,
		isBusy,
		onClose,
		onSelectDraft,
		onDeleteDraft
	}: Props = $props();

	let pendingOpenDraftId = $state<string | null>(null);
	let pendingDeleteDraftId = $state<string | null>(null);

	function formatDate(iso: string): string {
		try {
			return formatFullDate(iso, { withTime: true });
		} catch {
			return '';
		}
	}

	function handleOpenClick(draftId: string) {
		pendingDeleteDraftId = null;
		if (hasCurrentContent && draftId !== activeDraftId) {
			pendingOpenDraftId = draftId;
			return;
		}
		onSelectDraft(draftId, false);
	}

	function handleClose() {
		if (isBusy) return;
		pendingOpenDraftId = null;
		pendingDeleteDraftId = null;
		onClose();
	}
</script>

<Modal
	isOpen={open}
	title={t('publish.drafts.modalTitle')}
	maxWidth="520px"
	bodyPadding="0"
	onclose={handleClose}
>
	{#if pendingOpenDraftId}
		<div class="conflict-box">
			<p>{t('publish.drafts.conflictPrompt')}</p>
			<div class="conflict-actions">
				<button
					type="button"
					class="btn-primary"
					disabled={isBusy}
					onclick={() => {
						const id = pendingOpenDraftId;
						pendingOpenDraftId = null;
						if (id) onSelectDraft(id, true);
					}}
				>
					{t('publish.drafts.conflictSaveAndOpen')}
				</button>
				<button
					type="button"
					class="btn-danger-outline"
					disabled={isBusy}
					onclick={() => {
						const id = pendingOpenDraftId;
						pendingOpenDraftId = null;
						if (id) onSelectDraft(id, false);
					}}
				>
					{t('publish.drafts.conflictReplace')}
				</button>
				<button
					type="button"
					class="btn-secondary"
					disabled={isBusy}
					onclick={() => (pendingOpenDraftId = null)}
				>
					{t('common.actions.cancel')}
				</button>
			</div>
		</div>
	{/if}

	<div class="drafts-body">
		{#if isLoadingList}
			<p class="empty-state">{t('publish.drafts.loading')}</p>
		{:else if drafts.length === 0}
			<p class="empty-state">{t('publish.drafts.empty')}</p>
		{:else}
			<ul class="drafts-list">
				{#each drafts as draft (draft.id)}
					<li class={['draft-item', { 'is-active': draft.id === activeDraftId }]}>
						<div class="draft-thumb">
							{#if draft.thumbnailUrl}
								<img src={draft.thumbnailUrl} alt={t('publish.drafts.thumbAlt')} />
							{:else}
								<div class="thumb-placeholder">
									<Icon name="media.text" size={20} />
								</div>
							{/if}
						</div>

						<div class="draft-info">
							<div class="draft-preview">
								{draft.previewText || t('publish.drafts.untitled')}
							</div>
							<div class="draft-meta">
								<span>{t('publish.drafts.slidesCount', { count: draft.slidesCount })}</span>
								{#if draft.mediaCount > 0}
									<span>• {t('publish.drafts.mediaCount', { count: draft.mediaCount })}</span>
								{/if}
								<span>• {formatDate(draft.updatedAt)}</span>
							</div>
						</div>

						<div class="draft-actions">
							{#if pendingDeleteDraftId === draft.id}
								<button
									type="button"
									class="btn-small danger"
									disabled={isBusy}
									onclick={() => {
										pendingDeleteDraftId = null;
										onDeleteDraft(draft.id);
									}}
								>
									{t('publish.drafts.confirmDelete')}
								</button>
								<button
									type="button"
									class="btn-small"
									disabled={isBusy}
									onclick={() => (pendingDeleteDraftId = null)}
								>
									{t('publish.drafts.cancelDelete')}
								</button>
							{:else}
								<button
									type="button"
									class="btn-small primary"
									disabled={isBusy}
									onclick={() => handleOpenClick(draft.id)}
								>
									{t('publish.drafts.open')}
								</button>
								<button
									type="button"
									class="btn-icon-delete"
									disabled={isBusy}
									aria-label={t('publish.drafts.deleteAria')}
									onclick={() => {
										pendingOpenDraftId = null;
										pendingDeleteDraftId = draft.id;
									}}
								>
									<Icon name="action.close" size={14} />
								</button>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</Modal>

<style>
	.conflict-box {
		padding: 12px 16px;
		background: var(--warning-soft);
		border-bottom: 1px solid var(--warning-border);
	}

	.conflict-box p {
		margin: 0 0 10px 0;
		font-size: 0.88rem;
		color: #78350f;
		line-height: 1.4;
	}

	.conflict-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.btn-primary,
	.btn-secondary,
	.btn-danger-outline {
		padding: 7px 12px;
		border-radius: var(--radius-md);
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-danger-outline {
		background: var(--bg-surface);
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
	}

	.drafts-body {
		padding: 12px 16px 16px;
		overflow-y: auto;
		flex: 1;
	}

	.drafts-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.draft-item {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
		background: var(--bg-surface);
	}

	.draft-item.is-active {
		border-color: var(--bg-inverted);
		background: var(--bg-page);
	}

	.draft-thumb {
		width: 48px;
		height: 48px;
		border-radius: var(--radius-md);
		overflow: hidden;
		flex-shrink: 0;
		background: var(--bg-subtle);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.draft-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.thumb-placeholder {
		color: var(--text-muted);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.draft-info {
		flex: 1;
		min-width: 0;
	}

	.draft-preview {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		margin-bottom: 3px;
	}

	.draft-meta {
		font-size: 0.76rem;
		color: var(--text-muted);
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.draft-actions {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.btn-small {
		padding: 6px 10px;
		border-radius: 7px;
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.btn-small.primary {
		background: var(--bg-inverted);
		color: var(--text-on-inverted);
		border-color: var(--bg-inverted);
	}

	.btn-small.danger {
		background: var(--danger-hover);
		color: var(--text-on-accent);
		border-color: var(--danger);
	}

	.btn-icon-delete {
		width: 30px;
		height: 30px;
		border-radius: 7px;
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		color: var(--text-muted);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.btn-icon-delete:hover {
		color: var(--danger-hover);
		border-color: var(--danger-border);
		background: var(--danger-soft);
	}
</style>
