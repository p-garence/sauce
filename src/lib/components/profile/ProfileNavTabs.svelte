<script lang="ts">
	/**
	 * @component ProfileNavTabs
	 * @domain Profile
	 * @description Onglets de navigation entre les publications et favoris sur son propre profil
	 * @responsibilities
	 * - Proposer l'alternance entre l'onglet Publications et Favoris
	 * - Notifier le parent du changement d'onglet actif
	 */
	import { t } from '#lib/i18n/index.ts';
	interface Props {
		/** Onglet actif sélectionné */
		activeTab: 'posts' | 'likes';
		/** Callback déclenché lors du changement d'onglet */
		onTabChange: (tab: 'posts' | 'likes') => void;
	}

	let { activeTab, onTabChange }: Props = $props();
</script>

<div class="profile-tabs">
	<button
		type="button"
		class="tab-btn {activeTab === 'posts' ? 'active' : ''}"
		onclick={() => onTabChange('posts')}
	>
		{t('feed.profile.tabPosts')}
	</button>
	<button
		type="button"
		class="tab-btn {activeTab === 'likes' ? 'active' : ''}"
		onclick={() => onTabChange('likes')}
	>
		{t('feed.profile.tabLikes')}
	</button>
</div>

<style>
	.profile-tabs {
		display: flex;
		border-bottom: 1px solid var(--border-color);
		margin-top: 8px;
	}
	.tab-btn {
		flex: 1;
		background: none;
		border: none;
		padding: 14px;
		font-size: 0.95rem;
		font-weight: bold;
		color: var(--text-muted);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		transition: all 0.2s;
	}
	.tab-btn.active {
		color: var(--text-default);
		border-bottom-color: var(--text-default);
	}
	.tab-btn:hover:not(.active) {
		color: var(--text-muted);
		background: var(--bg-default);
	}
</style>
