<script lang="ts">
	/**
	 * @component ChatMembersCard
	 * @domain chat
	 * @description Liste des membres d'un groupe avec recherche d'utilisateurs, attribution des droits administrateur et exclusion.
	 *
	 * @responsibilities
	 * - Afficher la liste des participants avec leurs rôles et avatars.
	 * - Proposer l'ajout de nouveaux membres via `UserSearch` avec option administrateur.
	 * - Permettre la promotion d'un membre en administrateur (`?/toggleAdmin`).
	 * - Permettre l'exclusion d'un participant (`?/removeMember`).
	 */

	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/ui/Icon.svelte';
	import UserSearch from '#lib/components/profile/UserSearch.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { UserSearchResult } from '#lib/types/index.ts';

	interface Participant {
		userId: string;
		isAdmin: boolean;
		user?: {
			username: string | null;
			name: string | null;
			image: string | null;
		} | null;
	}

	interface Props {
		/** Identifiant du chat de groupe */
		chatId: string;
		/** Liste des participants */
		participants: Participant[];
		/** L'utilisateur courant est-il administrateur */
		isAdmin?: boolean;
		/** Identifiant de l'utilisateur connecté */
		currentUserId: string;
	}

	let { chatId, participants, isAdmin = false, currentUserId }: Props = $props();

	let errorMessage = $state('');

	let selectedUserToAdd = $state<UserSearchResult | null>(null);
	let inviteAsAdmin = $state(false);
	let addUserForm = $state<HTMLFormElement | null>(null);

	let existingMemberIds = $derived(participants.map((p) => p.userId));

	function handleUserSelect(user: UserSearchResult) {
		selectedUserToAdd = user;
		setTimeout(() => addUserForm?.requestSubmit(), 50);
	}
</script>

<section class="participants-section">
	<h3>{t('chat.infos.membersTitle', { count: participants.length })}</h3>

	{#if isAdmin}
		<div class="add-member-box">
			<h4>{t('chat.infos.addMemberTitle')}</h4>
			<label class="checkbox-label small-checkbox">
				<input type="checkbox" bind:checked={inviteAsAdmin} />
				{t('chat.infos.addAsAdmin')}
			</label>
			<UserSearch
				id={`add_group_${chatId}`}
				onSelect={handleUserSelect}
				excludeUserIds={existingMemberIds}
			/>

			<form
				bind:this={addUserForm}
				method="POST"
				action="?/addMember"
				{@attach enhance(() => {
					errorMessage = '';
					return async ({ result, update }) => {
						if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
							errorMessage = (result.data?.error as string) || t('chat.infos.addMemberError');
						}
						await update();
					};
				})}
			>
				<input type="hidden" name="username" value={selectedUserToAdd?.username || ''} />
				<input type="hidden" name="makeAdmin" value={inviteAsAdmin ? 'true' : 'false'} />
			</form>

			{#if errorMessage}
				<div class="error-msg" style="margin-top: 8px;">{errorMessage}</div>
			{/if}
		</div>
	{/if}

	<div class="members-list">
		{#each participants as p (p.userId)}
			<div class="member-item">
				<a
					href={p.user?.username ? resolve(`profil/${p.user.username}`) : resolve('chat')}
					class="member-info"
				>
					{#if p.user?.image}
						<img src={p.user.image} alt={p.user.username} class="avatar-small" />
					{:else}
						<div class="avatar-small-placeholder">
							{(p.user?.username || '?').charAt(0).toUpperCase()}
						</div>
					{/if}
					<div class="member-text">
						<span class="username">{p.user?.name || p.user?.username}</span>
						{#if p.isAdmin}
							<span class="badge admin">{t('chat.infos.adminBadge')}</span>
						{/if}
					</div>
				</a>

				{#if isAdmin && p.userId !== currentUserId}
					<div class="member-actions">
						{#if !p.isAdmin}
							<form method="POST" action="?/toggleAdmin" {@attach enhance()}>
								<input type="hidden" name="userId" value={p.userId} />
								<input type="hidden" name="action" value="promote" />
								<button
									type="submit"
									class="btn-text"
									onclick={(e) => {
										if (!confirm(t('chat.infos.confirmPromoteAdmin'))) e.preventDefault();
									}}
								>
									{t('chat.infos.promoteAdmin')}
								</button>
							</form>
						{/if}

						<form method="POST" action="?/removeMember" {@attach enhance()}>
							<input type="hidden" name="userId" value={p.userId} />
							<button
								type="submit"
								class="btn-remove"
								aria-label={t('chat.infos.excludeAria')}
								onclick={(e) => {
									if (!confirm(t('chat.infos.confirmExcludeMember'))) e.preventDefault();
								}}
							>
								<Icon name="action.close" size={14} />
							</button>
						</form>
					</div>
				{/if}
			</div>
		{/each}
	</div>
</section>

<style>
	.participants-section {
		width: 100%;
		box-sizing: border-box;
	}

	.participants-section h3 {
		margin-top: 0;
		font-size: 1.2rem;
		margin-bottom: 16px;
		border-bottom: 1px solid var(--border-subtle);
		padding-bottom: 8px;
	}

	.add-member-box {
		background: var(--accent-soft);
		padding: 16px;
		border-radius: var(--radius-lg);
		margin-bottom: 16px;
		border: 1px dashed #7dd3fc;
	}

	.add-member-box h4 {
		margin: 0 0 12px 0;
		font-size: 0.95rem;
		color: var(--accent-text);
	}

	.checkbox-label {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 500;
		cursor: pointer;
	}

	.small-checkbox {
		font-size: 0.85rem;
		margin-bottom: 12px;
	}

	.small-checkbox input[type='checkbox'] {
		width: 18px;
		height: 18px;
		margin: 0;
		cursor: pointer;
	}

	.members-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.member-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px;
		background: var(--bg-page);
		border-radius: var(--radius-lg);
	}

	.member-info {
		display: flex;
		align-items: center;
		gap: 12px;
		text-decoration: none;
		color: inherit;
	}

	.avatar-small,
	.avatar-small-placeholder {
		width: 40px;
		height: 40px;
		border-radius: 50%;
	}

	.avatar-small {
		object-fit: cover;
	}

	.avatar-small-placeholder {
		background: var(--bg-hover);
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: bold;
		color: var(--text-muted);
	}

	.member-text {
		display: flex;
		flex-direction: column;
	}

	.username {
		font-weight: 600;
		font-size: 1rem;
		color: var(--text-heading);
	}

	.badge.admin {
		font-size: 0.7rem;
		background: #e0245e;
		color: var(--text-on-accent);
		padding: 2px 6px;
		border-radius: var(--radius-lg);
		width: fit-content;
		font-weight: bold;
		margin-top: 4px;
	}

	.member-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.btn-text {
		background: none;
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
		padding: 4px 8px;
		border-radius: var(--radius-sm);
		font-size: 0.75rem;
		font-weight: bold;
		cursor: pointer;
		transition: background 0.2s;
	}

	.btn-text:hover {
		background: var(--bg-subtle);
	}

	.btn-remove {
		background: var(--danger-soft);
		color: var(--danger);
		border: none;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		font-weight: bold;
		cursor: pointer;
		transition: background 0.2s;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.btn-remove:hover {
		background: #fca5a5;
		color: var(--text-on-accent);
	}

	.error-msg {
		color: var(--danger);
		font-size: 0.9rem;
		font-weight: 600;
		text-align: center;
	}
</style>
