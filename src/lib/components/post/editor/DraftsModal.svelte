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
	import Icon from '$lib/components/ui/Icon.svelte';
	import type { PostDraftSummary } from '$lib/types';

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
		pendingOpenDraftId = null;
		pendingDeleteDraftId = null;
		onClose();
	}
</script>

{#if open}
	<div
		class="modal-backdrop"
		role="dialog"
		aria-modal="true"
		aria-label="Mes brouillons"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isBusy) handleClose();
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape' && !isBusy) handleClose();
		}}
	>
		<div class="modal-card">
			<div class="modal-header">
				<h2>Mes brouillons</h2>
				<button
					type="button"
					class="btn-close"
					onclick={handleClose}
					disabled={isBusy}
					aria-label="Fermer"
				>
					<Icon name="action.close" size={18} />
				</button>
			</div>

			{#if pendingOpenDraftId}
				<div class="conflict-box">
					<p>
						Vous avez déjà un post en cours dans l'éditeur. Que souhaitez-vous faire avant d'ouvrir
						ce brouillon ?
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

			<div class="modal-body">
				{#if isLoadingList}
					<p class="empty-state">Chargement des brouillons...</p>
				{:else if drafts.length === 0}
					<p class="empty-state">Aucun brouillon enregistré pour le moment.</p>
				{:else}
					<ul class="drafts-list">
						{#each drafts as draft (draft.id)}
							<li class="draft-item" class:is-active={draft.id === activeDraftId}>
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
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		z-index: 1000;
	}

	.modal-card {
		background: #ffffff;
		border-radius: 14px;
		width: 100%;
		max-width: 520px;
		max-height: 82dvh;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2);
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px;
		border-bottom: 1px solid #ececec;
	}

	.modal-header h2 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: #1a1a1a;
	}

	.btn-close {
		background: transparent;
		border: none;
		padding: 6px;
		border-radius: 8px;
		cursor: pointer;
		color: #555;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.btn-close:hover {
		background: #f3f4f6;
		color: #111;
	}

	.conflict-box {
		padding: 12px 16px;
		background: #fffbeb;
		border-bottom: 1px solid #fde68a;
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
		background: #ffffff;
		color: #dc2626;
		border: 1px solid #fca5a5;
	}

	.btn-secondary {
		background: #ffffff;
		color: #374151;
		border: 1px solid #d1d5db;
	}

	.modal-body {
		padding: 12px 16px 16px;
		overflow-y: auto;
		flex: 1;
	}

	.empty-state {
		text-align: center;
		color: #6b7280;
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
		border: 1px solid #e5e7eb;
		border-radius: 10px;
		background: #ffffff;
	}

	.draft-item.is-active {
		border-color: #1a1a1a;
		background: #fafafa;
	}

	.draft-thumb {
		width: 48px;
		height: 48px;
		border-radius: 8px;
		overflow: hidden;
		flex-shrink: 0;
		background: #f3f4f6;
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
		color: #6b7280;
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
		color: #111827;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		margin-bottom: 3px;
	}

	.draft-meta {
		font-size: 0.76rem;
		color: #6b7280;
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
		border: 1px solid #d1d5db;
		background: #ffffff;
		color: #1a1a1a;
	}

	.btn-small.primary {
		background: #1a1a1a;
		color: #ffffff;
		border-color: #1a1a1a;
	}

	.btn-small.danger {
		background: #dc2626;
		color: #ffffff;
		border-color: #dc2626;
	}

	.btn-icon-delete {
		width: 30px;
		height: 30px;
		border-radius: 7px;
		border: 1px solid #e5e7eb;
		background: #ffffff;
		color: #6b7280;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.btn-icon-delete:hover {
		color: #dc2626;
		border-color: #fca5a5;
		background: #fef2f2;
	}
</style>
