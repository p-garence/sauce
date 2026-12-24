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
			return new Date(iso).toLocaleString('fr-FR', {
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit'
			});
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

<Modal isOpen={open} title="Mes brouillons" maxWidth="520px" bodyPadding="0" onclose={handleClose}>
	{#if pendingOpenDraftId}
		<div class="conflict-box">
			<p>
				Vous avez déjà un post en cours dans l'éditeur. Que souhaitez-vous faire avant d'ouvrir ce
				brouillon ?
			</p>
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
					Sauvegarder l'actuel puis ouvrir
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
					Remplacer sans sauvegarder
				</button>
				<button
					type="button"
					class="btn-secondary"
					disabled={isBusy}
					onclick={() => (pendingOpenDraftId = null)}
				>
					Annuler
				</button>
			</div>
		</div>
	{/if}

	<div class="drafts-body">
		{#if isLoadingList}
			<p class="empty-state">Chargement des brouillons...</p>
		{:else if drafts.length === 0}
			<p class="empty-state">Aucun brouillon enregistré pour le moment.</p>
		{:else}
			<ul class="drafts-list">
				{#each drafts as draft (draft.id)}
					<li class={['draft-item', { 'is-active': draft.id === activeDraftId }]}>
						<div class="draft-thumb">
							{#if draft.thumbnailUrl}
								<img src={draft.thumbnailUrl} alt="Aperçu du brouillon" />
							{:else}
								<div class="thumb-placeholder">
									<Icon name="media.text" size={20} />
								</div>
							{/if}
						</div>

						<div class="draft-info">
							<div class="draft-preview">
								{draft.previewText || 'Brouillon sans texte'}
							</div>
							<div class="draft-meta">
								<span>{draft.slidesCount} panneau{draft.slidesCount > 1 ? 'x' : ''}</span>
								{#if draft.mediaCount > 0}
									<span>• {draft.mediaCount} média{draft.mediaCount > 1 ? 's' : ''}</span>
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
									Confirmer
								</button>
								<button
									type="button"
									class="btn-small"
									disabled={isBusy}
									onclick={() => (pendingDeleteDraftId = null)}
								>
									Non
								</button>
							{:else}
								<button
									type="button"
									class="btn-small primary"
									disabled={isBusy}
									onclick={() => handleOpenClick(draft.id)}
								>
									Ouvrir
								</button>
								<button
									type="button"
									class="btn-icon-delete"
									disabled={isBusy}
									aria-label="Supprimer ce brouillon"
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
		border-radius: 8px;
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-primary {
		background: #1a1a1a;
		color: #ffffff;
		border: 1px solid #1a1a1a;
	}

	.btn-danger-outline {
		background: var(--bg-surface);
		color: var(--danger-hover);
		border: 1px solid #fca5a5;
	}

	.btn-secondary {
		background: var(--bg-surface);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
	}

	.drafts-body {
		padding: 12px 16px 16px;
		overflow-y: auto;
		flex: 1;
	}

	.empty-state {
		text-align: center;
		color: var(--text-muted);
		font-size: 0.9rem;
		padding: 28px 12px;
		margin: 0;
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
		border-color: #1a1a1a;
		background: var(--bg-page);
	}

	.draft-thumb {
		width: 48px;
		height: 48px;
		border-radius: 8px;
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
		background: #1a1a1a;
		color: #ffffff;
		border-color: #1a1a1a;
	}

	.btn-small.danger {
		background: var(--danger-hover);
		color: #ffffff;
		border-color: #dc2626;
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
		border-color: #fca5a5;
		background: var(--danger-soft);
	}
</style>
