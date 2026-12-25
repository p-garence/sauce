<script lang="ts">
	import type { UserSearchResult } from '#lib/types/index.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import UserSearch from '#lib/components/profile/UserSearch.svelte';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import {
		generateSecureChatKey,
		getStoredChatKey,
		setStoredChatKey
	} from '#lib/client/utils/chatEncryption.ts';

	let mode = $state<'direct' | 'group'>('direct');
	let isEncrypted = $state(false);

	// État pour la création de groupe
	let groupName = $state('');
	let selectedUsers = $state<UserSearchResult[]>([]);
	let isSubmitting = $state(false);

	async function handleUserSelect(user: UserSearchResult) {
		if (mode === 'direct') {
			try {
				const res = await fetch(resolve(`api/chat/direct/${user.username}`), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ isEncrypted })
				});
				if (res.ok) {
					const { chatId, isNew } = await res.json();
					if (isEncrypted && isNew && !getStoredChatKey(chatId)) {
						setStoredChatKey(chatId, generateSecureChatKey());
					}
					goto(resolve(`chat/${chatId}`));
					return;
				}
			} catch (e) {
				console.error('Erreur lors de la création du chat', e);
			}
			goto(resolve(`api/chat/direct/${user.username}`));
		} else {
			if (!selectedUsers.find((u) => u.id === user.id)) {
				selectedUsers.push(user);
			}
		}
	}

	function removeUser(userId: string) {
		selectedUsers = selectedUsers.filter((u) => u.id !== userId);
	}

	async function createGroup() {
		if (!groupName.trim() || selectedUsers.length === 0) return;
		isSubmitting = true;

		try {
			const res = await fetch(resolve('api/chat/group/create'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: groupName.trim(),
					usernames: selectedUsers.map((u) => u.username),
					isEncrypted
				})
			});

			if (res.ok) {
				const { chatId, isNew } = await res.json();
				if (isEncrypted && isNew && !getStoredChatKey(chatId)) {
					setStoredChatKey(chatId, generateSecureChatKey());
				}
				goto(resolve(`chat/${chatId}`));
			}
		} catch (e) {
			console.error(e);
		} finally {
			isSubmitting = false;
		}
	}
</script>

<div class="new-chat-page">
	<PageHeader title={t('chat.create.title')} back_location="/chat" />

	<div class="mode-tabs">
		<button class={{ active: mode === 'direct' }} onclick={() => (mode = 'direct')}>
			{t('chat.create.tabDirect')}
		</button>

		<button class={{ active: mode === 'group' }} onclick={() => (mode = 'group')}>
			{t('chat.create.tabGroup')}
		</button>
	</div>

	<div class="encryption-option-bar">
		<label class="encryption-toggle-label">
			<input type="checkbox" bind:checked={isEncrypted} />
			<Icon name="status.lock" size={16} />
			<span>{t('chat.create.encryptedOption')}</span>
		</label>
	</div>

	{#if mode === 'group'}
		<div class="group-setup">
			<input
				type="text"
				bind:value={groupName}
				placeholder={t('chat.create.groupNamePlaceholder')}
				class="group-name-input"
			/>

			{#if selectedUsers.length > 0}
				<div class="selected-users">
					{#each selectedUsers as user (user.id)}
						<div class="user-chip">
							<img src={user.image || `https://ui-avatars.com/api/?name=${user.username}`} alt="" />
							<span>{user.name || user.username}</span>
							<button
								onclick={() => removeUser(user.id)}
								aria-label={t('chat.create.removeUserAria')}
							>
								<Icon name="action.close" size={12} />
							</button>
						</div>
					{/each}
				</div>
			{/if}

			<button
				class="create-group-btn"
				disabled={!groupName.trim() || selectedUsers.length === 0 || isSubmitting}
				onclick={createGroup}
			>
				{isSubmitting ? t('chat.create.creating') : t('chat.create.createGroup')}
			</button>
		</div>
	{/if}

	<div class="search-container">
		<UserSearch
			id="creer_discussion"
			onSelect={handleUserSelect}
			excludeUserIds={selectedUsers.map((u) => u.id)}
		/>
	</div>
</div>

<style>
	.new-chat-page {
		width: 100%;
		background: var(--bg-surface);
		flex: 1;
	}

	.mode-tabs {
		display: flex;
		border-bottom: 1px solid var(--border-color);
	}
	.mode-tabs button {
		flex: 1;
		padding: 12px;
		background: none;
		border: none;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		transition: all 0.2s;
	}
	.mode-tabs button.active {
		color: var(--primary);
		border-bottom-color: var(--primary);
	}

	.encryption-option-bar {
		padding: 12px 16px;
		background: var(--bg-page);
		border-bottom: 1px solid var(--border-color);
	}

	.encryption-toggle-label {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--text-primary);
		cursor: pointer;
		user-select: none;
	}

	.encryption-toggle-label input[type='checkbox'] {
		width: 18px;
		height: 18px;
		margin: 0;
		cursor: pointer;
	}

	.group-setup {
		padding: 16px;
		background: var(--bg-default);
		border-bottom: 1px solid var(--border-color);
	}
	.group-name-input {
		width: 100%;
		padding: 12px 16px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 1rem;
		margin-bottom: 12px;
		outline: none;
	}
	.group-name-input:focus {
		border-color: var(--primary);
	}

	.selected-users {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 12px;
	}
	.user-chip {
		display: flex;
		align-items: center;
		gap: 6px;
		background: var(--accent-soft);
		color: var(--accent-text);
		padding: 4px 8px 4px 4px;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 600;
	}
	.user-chip img {
		width: 20px;
		height: 20px;
		border-radius: 50%;
		object-fit: cover;
	}
	.user-chip button {
		background: none;
		border: none;
		color: var(--accent-text);
		font-weight: bold;
		cursor: pointer;
		padding: 0 4px;
	}

	.create-group-btn {
		width: 100%;
		padding: 12px;
		background: var(--primary);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-md);
		font-weight: bold;
		font-size: 1rem;
		cursor: pointer;
	}
	.create-group-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.search-container {
		padding: 16px;
	}
</style>
