<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		isOpen: boolean;
		likesCount: number;
		likes: Array<{
			id: string;
			username: string | null;
			name: string | null;
			image: string | null;
		}> | null;
		isLoading?: boolean;
		onClose: () => void;
	}

	let {
		isOpen = false,
		likesCount = 0,
		likes = null,
		isLoading = false,
		onClose
	}: Props = $props();
</script>

<!--
  @component StoryLikesDrawer
  @domain stories
  @description Tiroir modal affichant la liste des utilisateurs ayant aimé la story (accessible par l'auteur).
  @responsibilities
    - Afficher le nombre total de likes et l'état de chargement
    - Lister les profils des utilisateurs (avatar, nom complet, pseudo) avec redirection au clic
    - Gérer la fermeture au clic sur le backdrop ou la croix
-->

{#if isOpen}
	<div
		class="interactions-drawer-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) {
				e.stopPropagation();
				onClose();
			}
		}}
	>
		<div class="interactions-drawer" role="dialog" aria-modal="true" tabindex="-1">
			<header class="drawer-header">
				<h3 class="drawer-title">
					<Icon name="action.like" size={16} color="#ef4444" />
					{t('publish.stories.likesDrawerTitle', { count: likes?.length ?? likesCount })}
				</h3>
				<button
					type="button"
					class="btn-close-drawer"
					onclick={onClose}
					aria-label={t('common.actions.close')}
				>
					<Icon name="action.close" size={18} color="white" />
				</button>
			</header>

			<div class="drawer-body">
				{#if isLoading}
					<div class="drawer-loading">{t('common.status.loading')}</div>
				{:else if !likes || likes.length === 0}
					<div class="drawer-empty">{t('publish.stories.likesEmpty')}</div>
				{:else}
					<ul class="drawer-users-list">
						{#each likes as u (u.id)}
							<li class="drawer-user-row">
								<a
									href={resolve(`profil/${u.username || ''}`)}
									class="drawer-user-info"
									onclick={onClose}
								>
									{#if u.image}
										<img src={u.image} alt={u.username || ''} class="avatar-small" />
									{:else}
										<div class="avatar-small-placeholder">
											{(u.username || '?').charAt(0).toUpperCase()}
										</div>
									{/if}
									<div class="drawer-user-names">
										<strong>{u.name || u.username}</strong>
										<span>{formatUserHandle(u.username, page.url.host)}</span>
									</div>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.interactions-drawer-backdrop {
		position: absolute;
		inset: 0;
		background: rgba(0, 0, 0, 0.65);
		z-index: 50;
		display: flex;
		align-items: flex-end;
		backdrop-filter: blur(4px);
	}

	.interactions-drawer {
		background: var(--bg-surface);
		color: var(--text-primary);
		width: 100%;
		max-height: 70%;
		border-radius: 20px 20px 0 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		animation: ui-drawer-slide-up 0.22s ease-out;
		border-top: 1px solid var(--border-default);
		box-shadow: var(--shadow-lg);
	}

	.drawer-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border-default);
	}

	.drawer-title {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.btn-close-drawer {
		background: none;
		border: none;
		color: var(--text-muted);
		font-size: 1.1rem;
		cursor: pointer;
		padding: 4px;
		border-radius: var(--radius-sm);
	}

	.drawer-body {
		padding: 8px 16px 20px;
		overflow-y: auto;
		flex: 1;
	}

	.drawer-loading,
	.drawer-empty {
		text-align: center;
		padding: 32px 10px;
		color: var(--text-muted);
		font-size: 0.95rem;
	}

	.drawer-users-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.drawer-user-row {
		padding: 10px 0;
		border-bottom: 1px solid var(--border-subtle);
	}

	.drawer-user-info {
		display: flex;
		align-items: center;
		gap: 12px;
		text-decoration: none;
		color: var(--text-primary);
	}

	.avatar-small,
	.avatar-small-placeholder {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		flex-shrink: 0;
		object-fit: cover;
	}

	.avatar-small-placeholder {
		background: var(--accent);
		color: var(--text-on-accent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: bold;
		font-size: 0.95rem;
	}

	.drawer-user-names {
		display: flex;
		flex-direction: column;
	}

	.drawer-user-names strong {
		font-size: 0.92rem;
		color: var(--text-primary);
	}

	.drawer-user-names span {
		font-size: 0.8rem;
		color: var(--text-muted);
	}
</style>
