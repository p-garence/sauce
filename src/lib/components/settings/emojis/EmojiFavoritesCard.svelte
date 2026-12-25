<!--
  @component EmojiFavoritesCard
  @domain settings/emojis
  @description Carte de gestion des 6 émojis favoris personnels avec modale de recherche et de sélection rapide.
  @responsibilities
    - Présenter la grille des 6 emplacements favoris
    - Permettre la suppression d'un favori
    - Ouvrir la modale de sélection / remplacement avec recherche temps réel
    - Gérer la sélection et déclencher la mise à jour des favoris
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import type { EmojiItem } from '#lib/types/index.ts';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Propriétés du composant EmojiFavoritesCard
	 */
	interface Props {
		/** Identifiants des émojis favoris actuels de l'utilisateur (longueur max 6) */
		userFavoriteEmojiIds: string[];
		/** Tous les émojis connus de la bibliothèque pour résoudre les noms et URLs */
		allLibraryEmojis: EmojiItem[];
		/** Groupes de collections pour le sélecteur modal */
		pickerCollections: {
			id: string;
			name: string;
			isOwned: boolean;
			emojis: EmojiItem[];
		}[];
		/** Callback appelé lors de la sélection d'un nouvel émoji favori */
		onFavoriteSelected: (targetId: string | null, newEmojiId: string) => Promise<void> | void;
		/** Callback appelé pour retirer un favori */
		onFavoriteRemoved: (emojiId: string) => Promise<void> | void;
	}

	let {
		userFavoriteEmojiIds,
		allLibraryEmojis,
		pickerCollections,
		onFavoriteSelected,
		onFavoriteRemoved
	}: Props = $props();

	let isPickerModalOpen = $state(false);
	let targetReplacingEmojiId = $state<string | null>(null);

	let targetReplacingEmoji = $derived(
		targetReplacingEmojiId
			? allLibraryEmojis.find((e) => e.id === targetReplacingEmojiId) || null
			: null
	);

	let favoriteSlots = $derived.by(() => {
		const slots: { id: string | null; emoji: EmojiItem | null }[] = [];
		for (let i = 0; i < 6; i++) {
			const favId = userFavoriteEmojiIds[i];
			if (favId) {
				const em = allLibraryEmojis.find((e) => e.id === favId);
				slots.push({
					id: favId,
					emoji: em || { id: favId, name: 'emoji', url: '' }
				});
			} else {
				slots.push({ id: null, emoji: null });
			}
		}
		return slots;
	});

	function openEmojiPicker(slotEmojiId: string | null = null) {
		targetReplacingEmojiId = slotEmojiId;
		isPickerModalOpen = true;
	}

	function closeEmojiPicker() {
		isPickerModalOpen = false;
		targetReplacingEmojiId = null;
	}

	async function handleSelectEmoji(newEmojiId: string) {
		await onFavoriteSelected(targetReplacingEmojiId, newEmojiId);
		closeEmojiPicker();
	}
</script>

<SettingsCard title={t('settings.emojis.favoritesTitle')}>
	<p class="editor-desc">{t('settings.emojis.favoritesDesc')}</p>

	<div class="fav-slots-grid">
		{#each favoriteSlots as slot, idx (idx)}
			{#if slot.emoji}
				<div class="fav-slot-card filled">
					<button
						type="button"
						class="fav-slot-btn"
						onclick={() => slot.id && openEmojiPicker(slot.id)}
						title={t('settings.emojis.replaceTitle')}
					>
						{#if slot.emoji.url}
							<img
								src={slot.emoji.url}
								alt={t('settings.emojis.favoriteAlt')}
								class="fav-slot-img"
							/>
						{/if}
						<span class="fav-slot-replace-hint">{t('settings.emojis.replaceHint')}</span>
					</button>
					<button
						type="button"
						class="btn-remove-slot"
						title={t('settings.emojis.removeFavoriteTitle')}
						onclick={() => slot.id && onFavoriteRemoved(slot.id)}
					>
						✕
					</button>
				</div>
			{:else}
				<button
					type="button"
					class="fav-slot-card empty"
					onclick={() => openEmojiPicker(null)}
					title={t('settings.emojis.addFavoriteTitle')}
				>
					<span class="empty-slot-plus">+</span>
					<span class="empty-slot-label">{t('settings.emojis.slotLabel', { index: idx + 1 })}</span>
					<span class="empty-slot-sub">{t('settings.emojis.slotAdd')}</span>
				</button>
			{/if}
		{/each}
	</div>
</SettingsCard>

<Modal isOpen={isPickerModalOpen} maxWidth="580px" bodyPadding="0" onclose={closeEmojiPicker}>
	{#snippet header()}
		<div>
			<h3 class="picker-modal-title">
				{#if targetReplacingEmoji}
					{t('settings.emojis.pickerReplaceTitle')}
				{:else}
					{t('settings.emojis.pickerChooseTitle')}
				{/if}
			</h3>
			<p class="picker-modal-subtitle">
				{#if targetReplacingEmoji}
					{t('settings.emojis.pickerReplaceSubtitle')}
				{:else}
					{t('settings.emojis.pickerChooseSubtitle')}
				{/if}
			</p>
		</div>
	{/snippet}

	<div class="picker-body-scroll">
		{#if pickerCollections.length === 0}
			<div class="picker-empty-hint">
				{t('settings.emojis.pickerEmpty')}
			</div>
		{:else}
			{#each pickerCollections as col (col.id)}
				<div class="picker-collection-group">
					<div class="picker-group-header">
						<span class="picker-group-title">{col.name}</span>
						<span class="picker-group-badge">
							{col.isOwned
								? t('settings.emojis.pickerBadgeOwned')
								: t('settings.emojis.pickerBadgeSaved')}
						</span>
						<span class="picker-group-count">({col.emojis.length})</span>
					</div>

					<div class="picker-grid">
						{#each col.emojis as emoji (col.id + '_' + emoji.id)}
							{const isCurrentFav = $derived(userFavoriteEmojiIds.includes(emoji.id))}
							<button
								type="button"
								class={['picker-item-btn', { 'is-already-fav': isCurrentFav }]}
								title={isCurrentFav
									? t('settings.emojis.pickerAlreadyFavTitle')
									: t('settings.emojis.pickerSelectTitle')}
								onclick={() => handleSelectEmoji(emoji.id)}
							>
								<img
									src={emoji.url}
									alt={t('settings.emojis.pickerItemAlt')}
									class="picker-item-img"
								/>
								{#if isCurrentFav}
									<span class="picker-item-badge">{t('settings.emojis.pickerFavBadge')}</span>
								{/if}
							</button>
						{/each}
					</div>
				</div>
			{/each}
		{/if}
	</div>

	{#snippet footer()}
		<button type="button" class="btn-action-secondary" onclick={closeEmojiPicker}>
			{t('settings.emojis.pickerCancel')}
		</button>
	{/snippet}
</Modal>

<style>
	.editor-desc {
		margin: 0 0 16px 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.fav-slots-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(105px, 1fr));
		gap: 12px;
		margin-top: 12px;
	}

	.fav-slot-card {
		border-radius: var(--radius-lg);
		min-height: 60px;
		display: flex;
		flex-direction: column;
		position: relative;
		transition: all 0.2s ease;
		background: var(--bg-surface);
	}

	.fav-slot-card.filled {
		border: 1px solid var(--border-strong);
		box-shadow: var(--shadow-sm);
	}

	.fav-slot-card.filled:hover {
		border-color: var(--accent);
		box-shadow: var(--shadow-sm);
	}

	.fav-slot-btn {
		width: 100%;
		height: 100%;
		background: none;
		border: none;
		padding: 10px 8px 8px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		gap: 4px;
		border-radius: var(--radius-lg);
	}

	.fav-slot-img {
		width: 44px;
		height: 44px;
		object-fit: contain;
	}

	.fav-slot-replace-hint {
		font-size: 0.65rem;
		color: var(--accent-hover);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		opacity: 0.8;
	}

	.fav-slot-btn:hover .fav-slot-replace-hint {
		opacity: 1;
		text-decoration: underline;
	}

	.btn-remove-slot {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		border: 1px solid var(--border-default);
		background: var(--bg-surface);
		color: var(--text-faint);
		font-size: 0.65rem;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: all 0.15s ease;
		padding: 0;
	}

	.btn-remove-slot:hover {
		background: var(--danger-soft);
		color: var(--danger-hover);
		border-color: var(--danger-border);
	}

	.fav-slot-card.empty {
		border: 2px dashed var(--border-strong);
		background: var(--bg-page);
		cursor: pointer;
		align-items: center;
		justify-content: center;
		padding: 12px 8px;
		gap: 2px;
	}

	.fav-slot-card.empty:hover {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.empty-slot-plus {
		font-size: 1.4rem;
		line-height: 1;
		color: var(--text-faint);
		font-weight: 300;
	}

	.fav-slot-card.empty:hover .empty-slot-plus {
		color: var(--accent);
	}

	.empty-slot-label {
		font-size: 0.7rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.empty-slot-sub {
		font-size: 0.65rem;
		color: var(--text-faint);
	}

	.picker-modal-title {
		margin: 0;
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.picker-modal-subtitle {
		margin: 2px 0 0 0;
		font-size: 0.8rem;
		color: var(--text-muted);
		font-weight: normal;
	}

	.picker-body-scroll {
		padding: 16px;
		overflow-y: auto;
		max-height: calc(85vh - 180px);
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.picker-empty-hint {
		padding: 24px 16px;
		text-align: center;
		color: var(--text-muted);
		font-size: 0.88rem;
		line-height: 1.5;
	}

	.picker-collection-group {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.picker-group-header {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.85rem;
	}

	.picker-group-title {
		font-weight: 700;
		color: var(--text-primary);
	}

	.picker-group-badge {
		font-size: 0.7rem;
		padding: 2px 8px;
		background: var(--bg-subtle);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		font-weight: 600;
	}

	.picker-group-count {
		font-size: 0.75rem;
		color: var(--text-faint);
	}

	.picker-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
		gap: 8px;
	}

	.picker-item-btn {
		background: transparent;
		border: 1px solid transparent;
		border-radius: 10px;
		padding: 8px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		position: relative;
		gap: 4px;
		transition: all 0.15s ease;
	}

	.picker-item-btn:hover {
		background: var(--bg-subtle);
		transform: translateY(-1px);
	}

	.picker-item-btn.is-already-fav {
		border-color: #facc15;
		background: #fefce8;
	}

	.picker-item-img {
		width: 36px;
		height: 36px;
		object-fit: contain;
	}

	.picker-item-badge {
		position: absolute;
		top: 2px;
		right: 2px;
		background: #facc15;
		color: var(--warning-text);
		font-size: 0.58rem;
		font-weight: 700;
		padding: 1px 4px;
		border-radius: var(--radius-xs);
	}

	.btn-action-secondary {
		padding: 8px 16px;
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.85rem;
		cursor: pointer;
	}
</style>
