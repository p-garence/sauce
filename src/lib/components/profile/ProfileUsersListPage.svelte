<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import FollowButton from '#lib/components/profile/FollowButton.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import type { IconId } from '#lib/icons/types.ts';

	interface ProfileListUser {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
	}

	let {
		title,
		profileUsername,
		users,
		currentUserId,
		emptyIcon = 'status.users',
		emptyMessage
	}: {
		title: string;
		profileUsername: string | null | undefined;
		users: ProfileListUser[];
		currentUserId: string | null | undefined;
		emptyIcon?: IconId;
		emptyMessage: string;
	} = $props();
</script>

<!--
  @component ProfileUsersListPage
  @domain profile
  @description Liste paginable d'utilisateurs rattachée à un profil (abonnés, abonnements, amis en commun).
-->

<div class="page-container">
	<PageHeader
		{title}
		username={profileUsername ?? undefined}
		back_location="/profil/{profileUsername}"
	/>

	<div class="list-container">
		{#if users.length === 0}
			<EmptyState icon={emptyIcon} message={emptyMessage} />
		{/if}

		{#each users as user (user.id)}
			<div class="user-row">
				<a href={resolve(`profil/${user.username}`)} class="user-info">
					<Avatar
						src={user.image}
						name={user.name}
						username={user.username}
						alt={user.username || 'Avatar'}
						size="44px"
					/>
					<div class="names">
						<strong>{user.name || user.username}</strong>
						<span>{formatUserHandle(user.username, page.url.host)}</span>
					</div>
				</a>

				{#if user.id !== currentUserId}
					<div class="action-btn">
						<FollowButton targetId={user.id} variant="small" />
					</div>
				{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	.page-container {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		flex: 1;
	}

	.list-container {
		padding: 8px 16px;
	}

	.user-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 0;
		border-bottom: 1px solid var(--border-subtle);
	}

	.user-info {
		display: flex;
		align-items: center;
		gap: 12px;
		text-decoration: none;
		color: inherit;
		flex: 1;
		min-width: 0;
	}

	.names {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.names strong {
		font-size: 0.95rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text-heading);
	}

	.names span {
		font-size: 0.85rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.action-btn {
		flex-shrink: 0;
		margin-left: 12px;
	}
</style>
