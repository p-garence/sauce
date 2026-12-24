<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import FollowButton from '#lib/components/profile/FollowButton.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';

	interface LikerUser {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
		isFollowing: boolean;
	}

	let {
		isOpen = false,
		onClose,
		postId = '',
		storyId = '',
		title = 'Mentions J’aime'
	}: {
		isOpen: boolean;
		onClose: () => void;
		postId?: string;
		storyId?: string;
		title?: string;
	} = $props();

	let currentUserId = $derived(page.data.sessionUser?.id || '');
	let users = $state<LikerUser[]>([]);
	let isLoading = $state(false);
	let errorMsg = $state<string | null>(null);

	$effect(() => {
		if (isOpen && (postId || storyId)) {
			loadLikes();
		} else {
			users = [];
			errorMsg = null;
		}
	});

	async function loadLikes() {
		isLoading = true;
		errorMsg = null;

		try {
			const endpoint = postId
				? `/api/posts/${postId}/likes`
				: `/api/stories/${storyId}/interactions`;

			const res = await fetch(endpoint);
			if (!res.ok) throw new Error('Impossible de charger les mentions J’aime');
			const data = await res.json();
			users = data.likes || [];
		} catch (err: unknown) {
			errorMsg = err instanceof Error ? err.message : 'Une erreur est survenue';
		} finally {
			isLoading = false;
		}
	}
</script>

<!--
  @component LikesModal
  @domain post
  @description Modale affichant la liste des utilisateurs ayant aimé une publication.
-->

<Modal {isOpen} {title} maxWidth="440px" bodyPadding="8px 0" onclose={onClose}>
	{#if isLoading}
		<div class="loading-state">
			<span class="ui-spinner spinner"></span>
			<p>Chargement...</p>
		</div>
	{:else if errorMsg}
		<div class="error-state">
			<p>{errorMsg}</p>
		</div>
	{:else if users.length === 0}
		<div class="empty-state">
			<p>Aucune mention J’aime pour le moment.</p>
		</div>
	{:else}
		<ul class="users-list">
			{#each users as u (u.id)}
				<li class="user-row">
					<a href={resolve(`profil/${u.username || ''}`)} class="user-info" onclick={onClose}>
						<Avatar src={u.image} name={u.name} username={u.username} size={44} />

						<div class="names">
							<strong class="display-name">{u.name || u.username}</strong>
							{#if u.username}
								<span class="username">{formatUserHandle(u.username, page.url.host)}</span>
							{/if}
						</div>
					</a>

					{#if u.id !== currentUserId}
						<div class="follow-action">
							<FollowButton
								targetId={u.id}
								variant="small"
								initialStatus={u.isFollowing ? 'following' : 'none'}
							/>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</Modal>

<style>
	.loading-state,
	.error-state,
	.empty-state {
		padding: var(--space-8) var(--space-5);
		text-align: center;
		color: var(--text-muted);
		font-size: var(--text-base);
	}

	.spinner {
		width: 24px;
		height: 24px;
		border-width: 3px;
		border-top-color: var(--text-primary);
		margin-bottom: var(--space-2);
	}

	.users-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.user-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px var(--space-5);
		transition: background-color var(--transition-fast);
		gap: var(--space-3);
	}

	.user-row:hover {
		background-color: var(--bg-page);
	}

	.user-info {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		text-decoration: none;
		color: inherit;
		min-width: 0;
		flex: 1;
	}

	.names {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.display-name {
		font-size: var(--text-base);
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.username {
		font-size: var(--text-sm);
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.follow-action {
		flex-shrink: 0;
	}
</style>
