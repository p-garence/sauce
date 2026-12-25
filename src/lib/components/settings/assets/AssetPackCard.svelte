<!--
  @component AssetPackCard
  @domain settings/assets
  @description Carte de présentation d'un pack d'icônes ou d'une collection d'émojis avec aperçu et actions adaptées.
  @responsibilities
    - Afficher le nom, la description et le nombre d'éléments
    - Rendre une prévisualisation miniature des premiers éléments
    - Afficher les badges d'état (Actif, En cours d'édition, Publié)
    - Proposer les boutons d'action (Activer/Désactiver, Éditer, Publier, Supprimer ou Retirer des favoris)
-->
<script lang="ts">
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant AssetPackCard
	 */
	interface Props {
		/** Identifiant unique du pack ou de la collection */
		id: string;
		/** Nom du pack */
		name: string;
		/** Description optionnelle */
		description?: string | null;
		/** Nombre total d'éléments dans le pack */
		itemCount: number;
		/** Libellé de l'élément (ex: "icône", "émoji") */
		itemLabel?: string;
		/** URLs des vignettes de prévisualisation */
		previews?: string[];
		/** Le pack est-il actuellement actif dans le profil utilisateur ? */
		isActive?: boolean;
		/** Le pack est-il actuellement chargé dans l'éditeur ? */
		isEditing?: boolean;
		/** Le pack a-t-il été publié publiquement ? */
		isPublished?: boolean;
		/** L'utilisateur est-il le créateur/propriétaire ? */
		isOwned?: boolean;
		/** Callback pour activer le pack */
		onActivate?: () => void;
		/** Callback pour désactiver le pack */
		onDeactivate?: () => void;
		/** Callback pour charger le pack dans l'éditeur */
		onEdit?: () => void;
		/** Callback pour publier le pack sur le feed public */
		onPublish?: () => void;
		/** Callback pour supprimer définitivement le pack (propriétaire) */
		onDelete?: () => void;
		/** Callback pour retirer le pack sauvegardé de sa bibliothèque */
		onRemoveSaved?: () => void;
		/** Nombre de likes du pack */
		likesCount?: number;
		/** L'utilisateur courant a-t-il aimé ce pack ? */
		isLiked?: boolean;
		/** Callback pour aimer ou ne plus aimer le pack (bouton masqué si absent) */
		onLike?: () => void;
	}

	let {
		id,
		name,
		description,
		itemCount,
		itemLabel,
		previews = [],
		isActive = false,
		isEditing = false,
		isPublished = false,
		isOwned = true,
		onActivate,
		onDeactivate,
		onEdit,
		onPublish,
		onDelete,
		onRemoveSaved,
		likesCount = 0,
		isLiked = false,
		onLike
	}: Props = $props();

	const resolvedItemLabel = $derived(itemLabel ?? t('settings.assets.defaultItemLabel'));
</script>

<div class={['pack-card', { 'is-active': isActive, 'is-editing': isEditing }]} data-pack-id={id}>
	<div class="pack-card-header">
		<div>
			<strong class="pack-title">{name}</strong>
			{#if isActive}
				<span class="active-badge">{t('settings.assets.badgeActive')}</span>
			{/if}
			{#if isEditing}
				<span class="editing-badge">{t('settings.assets.badgeEditing')}</span>
			{/if}
			{#if isPublished}
				<span class="published-badge">{t('settings.assets.badgePublished')}</span>
			{/if}
		</div>
		<span class="pack-meta">
			{itemCount}
			{resolvedItemLabel}{itemCount > 1 ? 's' : ''}
		</span>
	</div>

	{#if description}
		<p class="pack-description">{description}</p>
	{/if}

	{#if previews.length > 0}
		<div class="pack-mini-preview">
			{#each previews.slice(0, 10) as previewUrl, idx (`${previewUrl}_${idx}`)}
				<img src={previewUrl} alt={t('settings.assets.previewAlt')} class="mini-asset-img" />
			{/each}
			{#if itemCount > 10}
				<span class="more-indicator">+{itemCount - 10}</span>
			{/if}
		</div>
	{/if}

	<div class="pack-actions">
		{#if onLike}
			<button
				type="button"
				class={['btn-pack-like', { liked: isLiked }]}
				aria-pressed={isLiked}
				onclick={onLike}
			>
				{isLiked ? '♥' : '♡'}
				{likesCount}
			</button>
		{/if}

		{#if isActive && onDeactivate}
			<button type="button" class="btn-pack-secondary" onclick={onDeactivate}>
				{t('settings.assets.deactivateButton')}
			</button>
		{:else if !isActive && onActivate}
			<button type="button" class="btn-pack-primary" onclick={onActivate}>
				{t('settings.assets.activateButton')}
			</button>
		{/if}

		{#if isOwned && onEdit}
			<button type="button" class={['btn-pack-edit', { editing: isEditing }]} onclick={onEdit}>
				{isEditing ? t('settings.assets.editingButton') : t('settings.assets.editButton')}
			</button>
		{/if}

		{#if isOwned && onPublish}
			<button type="button" class="btn-pack-publish" onclick={onPublish}>
				{t('settings.assets.publishButton')}
			</button>
		{/if}

		{#if isOwned && onDelete}
			<button type="button" class="btn-pack-delete" onclick={onDelete}>
				{t('settings.assets.deleteButton')}
			</button>
		{/if}

		{#if !isOwned && onRemoveSaved}
			<button type="button" class="btn-pack-delete" onclick={onRemoveSaved}>
				{t('settings.assets.removeSavedButton')}
			</button>
		{/if}
	</div>
</div>

<style>
	.pack-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		transition:
			border-color 0.15s ease,
			box-shadow 0.15s ease;
	}

	.pack-card.is-active {
		border-color: var(--accent);
		background: var(--accent-soft);
		box-shadow: var(--shadow-md);
	}

	.pack-card.is-editing {
		border-color: var(--warning);
	}

	.pack-card-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
	}

	.pack-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		margin-right: 8px;
	}

	.pack-meta {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.active-badge {
		font-size: 0.7rem;
		font-weight: 600;
		background: var(--accent);
		color: var(--text-on-accent);
		padding: 2px 8px;
		border-radius: var(--radius-lg);
	}

	.editing-badge {
		font-size: 0.7rem;
		font-weight: 600;
		background: var(--warning);
		color: var(--text-on-accent);
		padding: 2px 8px;
		border-radius: var(--radius-lg);
	}

	.published-badge {
		font-size: 0.7rem;
		font-weight: 600;
		background: var(--success);
		color: var(--text-on-accent);
		padding: 2px 8px;
		border-radius: var(--radius-lg);
	}

	.pack-description {
		margin: 0;
		font-size: 0.85rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.pack-mini-preview {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		padding: 4px 0;
	}

	.mini-asset-img {
		width: 28px;
		height: 28px;
		object-fit: contain;
	}

	.more-indicator {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-muted);
		background: var(--bg-subtle);
		padding: 4px 8px;
		border-radius: 10px;
	}

	.pack-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 4px;
	}

	.btn-pack-primary,
	.btn-pack-secondary,
	.btn-pack-edit,
	.btn-pack-publish,
	.btn-pack-delete {
		padding: 5px 12px;
		border-radius: var(--radius-sm);
		font-size: 0.8rem;
		font-weight: 500;
		cursor: pointer;
		transition: all 0.15s ease;
		border: 1px solid transparent;
	}

	.btn-pack-like {
		padding: 5px 12px;
		border-radius: var(--radius-sm);
		font-size: 0.8rem;
		font-weight: 500;
		cursor: pointer;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
	}
	.btn-pack-like.liked {
		color: var(--danger-hover);
		border-color: var(--danger-border);
	}

	.btn-pack-primary {
		background: var(--accent);
		color: var(--text-on-accent);
	}
	.btn-pack-primary:hover {
		background: var(--accent-hover);
	}

	.btn-pack-secondary {
		background: var(--bg-hover);
		color: var(--text-secondary);
	}
	.btn-pack-secondary:hover {
		background: var(--border-strong);
	}

	.btn-pack-edit {
		background: var(--bg-surface);
		border-color: var(--border-strong);
		color: var(--text-secondary);
	}
	.btn-pack-edit:hover {
		background: var(--bg-subtle);
	}
	.btn-pack-edit.editing {
		border-color: var(--warning);
		color: var(--warning-text);
		background: var(--warning-soft);
	}

	.btn-pack-publish {
		background: var(--success-soft);
		border-color: var(--success-border);
		color: var(--success-text);
	}
	.btn-pack-publish:hover {
		background: #d1fae5;
	}

	.btn-pack-delete {
		background: var(--bg-surface);
		border-color: var(--danger-border);
		color: var(--danger-hover);
	}
	.btn-pack-delete:hover {
		background: var(--danger-soft);
	}
</style>
