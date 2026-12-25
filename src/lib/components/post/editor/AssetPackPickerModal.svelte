<script lang="ts">
	/**
	 * @component AssetPackPickerModal
	 * @domain post
	 * @description Modale de sélection d'un pack d'icônes ou d'émojis personnalisés appartenant à l'utilisateur pour l'attacher à une publication.
	 *
	 * @responsibilities
	 * - Afficher la liste à onglets des packs d'icônes et collections d'émojis créés par l'utilisateur.
	 * - Permettre la sélection rapide avec prévisualisation des éléments du pack.
	 * - Rediriger vers les paramètres de gestion de packs si la bibliothèque est vide.
	 */

	import { resolve } from '$app/paths';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { EmojiItem, EmojiSet, IconSet } from '#lib/types/index.ts';

	interface Props {
		/** Indique si la modale est actuellement ouverte */
		isOpen: boolean;
		/** Packs d'icônes possédés par l'utilisateur */
		userOwnedIconSets?: IconSet[];
		/** Collections d'émojis possédées par l'utilisateur */
		userOwnedEmojiSets?: EmojiSet[];
		/** Callback déclenché lors du choix d'un pack d'icônes */
		onSelectIconSet: (set: IconSet) => void;
		/** Callback déclenché lors du choix d'un pack d'émojis */
		onSelectEmojiSet: (set: EmojiSet) => void;
		/** Callback de fermeture de la modale */
		onClose: () => void;
	}

	let {
		isOpen,
		userOwnedIconSets = [],
		userOwnedEmojiSets = [],
		onSelectIconSet,
		onSelectEmojiSet,
		onClose
	}: Props = $props();

	let activeTab = $state<'icons' | 'emojis'>('icons');
</script>

<Modal
	{isOpen}
	title={t('publish.assetPicker.modalTitle')}
	maxWidth="500px"
	bodyPadding="0"
	onclose={onClose}
>
	<div class="modal-tabs">
		<button
			type="button"
			class={['modal-tab', { active: activeTab === 'icons' }]}
			onclick={() => (activeTab = 'icons')}
		>
			<Icon name="status.palette" size={16} />
			<span>{t('publish.assetPicker.tabIcons', { count: userOwnedIconSets.length })}</span>
		</button>
		<button
			type="button"
			class={['modal-tab', { active: activeTab === 'emojis' }]}
			onclick={() => (activeTab = 'emojis')}
		>
			<Icon name="status.tag" size={16} />
			<span>{t('publish.assetPicker.tabEmojis', { count: userOwnedEmojiSets.length })}</span>
		</button>
	</div>

	<div class="picker-body">
		{#if activeTab === 'icons'}
			{#if userOwnedIconSets.length === 0}
				<div class="empty-packs-notice">
					<p>{t('publish.assetPicker.emptyIcons')}</p>

					<a href={resolve('parametres?tab=icons')} class="link-settings">
						{t('publish.assetPicker.manageIcons')}
					</a>
				</div>
			{:else}
				<div class="packs-picker-list">
					{#each userOwnedIconSets as set (set.id)}
						{const iconsCount = $derived(Object.keys(set.icons || {}).length)}
						<div class="picker-item-card">
							<div class="picker-item-info">
								<strong class="picker-item-name">{set.name}</strong>
								<span class="picker-item-meta">
									{t('publish.assetPicker.iconsCount', { count: iconsCount })}
								</span>
								{#if set.description}
									<p class="picker-item-desc">{set.description}</p>
								{/if}
								<div class="picker-thumbs-row">
									{#each Object.entries(set.icons || {}).slice(0, 6) as [k, u] (k)}
										<img src={u} alt={k} class="picker-thumb" />
									{/each}
								</div>
							</div>
							<button type="button" class="btn-select-pack" onclick={() => onSelectIconSet(set)}>
								{t('publish.assetPicker.choose')}
							</button>
						</div>
					{/each}
				</div>
			{/if}
		{:else if userOwnedEmojiSets.length === 0}
			<div class="empty-packs-notice">
				<p>{t('publish.assetPicker.emptyEmojis')}</p>

				<a href={resolve('parametres?tab=emojis')} class="link-settings">
					{t('publish.assetPicker.manageEmojis')}
				</a>
			</div>
		{:else}
			<div class="packs-picker-list">
				{#each userOwnedEmojiSets as set (set.id)}
					{const emList = $derived((set.emojis as EmojiItem[]) || [])}
					<div class="picker-item-card">
						<div class="picker-item-info">
							<strong class="picker-item-name">{set.name}</strong>
							<span class="picker-item-meta">
								{t('publish.assetPicker.emojisCount', { count: emList.length })}
							</span>
							{#if set.description}
								<p class="picker-item-desc">{set.description}</p>
							{/if}
							<div class="picker-thumbs-row">
								{#each emList.slice(0, 6) as em (em.id || em.name || em.url)}
									<img src={em.url} alt={em.name} class="picker-thumb" />
								{/each}
							</div>
						</div>
						<button type="button" class="btn-select-pack" onclick={() => onSelectEmojiSet(set)}>
							{t('publish.assetPicker.choose')}
						</button>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</Modal>

<style>
	.modal-tabs {
		display: flex;
		border-bottom: 1px solid var(--border-default);
		background: var(--bg-page);
	}

	.modal-tab {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: var(--space-3);
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
	}

	.modal-tab.active {
		color: var(--accent-hover);
		border-bottom-color: var(--accent-hover);
		background: var(--bg-surface);
	}

	.picker-body {
		padding: var(--space-4) var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.empty-packs-notice {
		text-align: center;
		padding: 32px 16px;
		color: var(--text-muted);
		font-size: 0.9rem;
	}

	.link-settings {
		display: inline-block;
		margin-top: 8px;
		color: var(--accent-hover);
		font-weight: 600;
		text-decoration: underline;
	}

	.packs-picker-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.picker-item-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
		background: var(--bg-page);
		gap: 12px;
	}

	.picker-item-info {
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex: 1;
		min-width: 0;
	}

	.picker-item-name {
		font-size: 0.95rem;
		color: var(--text-primary);
	}

	.picker-item-meta {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.picker-item-desc {
		margin: 0;
		font-size: 0.8rem;
		color: var(--text-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.picker-thumbs-row {
		display: flex;
		gap: 6px;
		margin-top: 2px;
	}

	.picker-thumb {
		width: 24px;
		height: 24px;
		object-fit: contain;
	}

	.btn-select-pack {
		padding: 6px 14px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
		transition: background 0.15s;
	}

	.btn-select-pack:hover {
		background: var(--accent-hover);
	}
</style>
