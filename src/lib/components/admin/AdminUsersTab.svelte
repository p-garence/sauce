<!--
  @component AdminUsersTab
  @domain Admin / Users
  @description Onglet d'administration et de modération des utilisateurs avec menu contextuel d'actions
  @responsibilities
  - Afficher la liste des utilisateurs enregistrés avec filtrage instantané par pseudo, nom ou email
  - Renommer des utilisateurs et modifier leur quota d'espace multimédia (upload)
  - Proposer un menu d'options contextuel (...) par utilisateur : Mail de reset, Bannir/Débannir, Ajouter des clés, Nommer admin
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import type { MenuAction } from '#lib/types/index.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';
	import { canChangeUserRole, canManageTargetUser, isOwner } from '#lib/permissions/roles.ts';

	export interface AdminUserItem {
		id: string;
		username: string | null;
		name: string | null;
		email: string;
		role: string;
		isBanned: boolean;
		storageQuotaBytes?: number | null;
		maxInvites: number;
		inviter?: { username: string | null } | null;
	}

	interface Props {
		/** Liste des utilisateurs retournés par le serveur */
		users: AdminUserItem[];
		/** Identifiant de l'administrateur connecté */
		currentUserId?: string;
		/** Rôle de l'administrateur connecté ('owner' | 'admin') */
		currentUserRole?: string | null;
	}

	let { users = [], currentUserId = '', currentUserRole = null }: Props = $props();

	let currentActor = $derived({ id: currentUserId, role: currentUserRole });

	let userSearch = $state('');
	let hiddenActionForm = $state<HTMLFormElement>();
	let targetActionUrl = $state('?/toggleBan');
	let selectedUserId = $state('');
	let selectedRole = $state('admin');
	let feedbackMessage = $state<string | null>(null);
	let feedbackType = $state<'success' | 'error'>('success');

	const filteredUsers = $derived(
		users.filter((u) => {
			const query = userSearch.toLowerCase().trim();
			if (!query) return true;
			return (
				(u.username && u.username.toLowerCase().includes(query)) ||
				(u.name && u.name.toLowerCase().includes(query)) ||
				(u.email && u.email.toLowerCase().includes(query))
			);
		})
	);

	function submitAction(
		actionName: string,
		userId: string,
		confirmMessage?: string,
		roleValue?: string
	) {
		if (confirmMessage && !confirm(confirmMessage)) return;
		selectedUserId = userId;
		if (roleValue) selectedRole = roleValue;
		targetActionUrl = `?/${actionName}`;
		tick().then(() => {
			hiddenActionForm?.requestSubmit();
		});
	}

	function canEditUserMeta(u: AdminUserItem): boolean {
		return (
			(currentUserId === u.id && isOwner(currentUserRole)) || canManageTargetUser(currentActor, u)
		);
	}

	function getUserActions(u: AdminUserItem): MenuAction[] {
		const userLabel = u.username || u.name || t('admin.users.fallbackUser');
		const list: MenuAction[] = [];

		if (canManageTargetUser(currentActor, u)) {
			list.push(
				{
					label: t('admin.users.actionResetMail'),
					onClick: () => {
						submitAction(
							'sendResetPassword',
							u.id,
							t('admin.users.confirmResetMail', { user: userLabel, email: u.email })
						);
					}
				},
				{
					label: t('admin.users.actionAddInvites'),
					onClick: () => {
						submitAction(
							'addInvites',
							u.id,
							t('admin.users.confirmAddInvites', { user: userLabel })
						);
					}
				}
			);
		} else if (currentUserId === u.id && isOwner(currentUserRole)) {
			list.push({
				label: t('admin.users.actionAddInvites'),
				onClick: () => {
					submitAction('addInvites', u.id, t('admin.users.confirmAddInvites', { user: userLabel }));
				}
			});
		}

		if (canChangeUserRole(currentActor, u)) {
			if (u.role !== 'admin') {
				list.push({
					label: t('admin.users.actionMakeAdmin'),
					onClick: () => {
						submitAction('makeAdmin', u.id, t('admin.users.confirmMakeAdmin', { user: userLabel }));
					}
				});
			} else {
				list.push({
					label: t('admin.users.actionRevokeAdmin'),
					onClick: () => {
						submitAction(
							'updateRole',
							u.id,
							t('admin.users.confirmRevokeAdmin', { user: userLabel }),
							'user'
						);
					}
				});
			}
		}

		if (canManageTargetUser(currentActor, u)) {
			list.push({
				label: u.isBanned ? t('admin.users.actionUnban') : t('admin.users.actionBan'),
				variant: u.isBanned ? 'default' : 'danger',
				dividerBelow: false,
				onClick: () => {
					submitAction(
						'toggleBan',
						u.id,
						u.isBanned
							? t('admin.users.confirmUnban', { user: userLabel })
							: t('admin.users.confirmBan', { user: userLabel })
					);
				}
			});
		}

		return list;
	}

	function promptRename(
		e: MouseEvent,
		currentUsername: string,
		currentName: string,
		formElement: HTMLFormElement
	) {
		e.preventDefault();
		const newName = prompt(
			t('admin.users.promptRename', { username: currentUsername }),
			currentName
		);
		if (newName) {
			const input = formElement.querySelector('input[name="newName"]') as HTMLInputElement;
			input.value = newName;
			formElement.requestSubmit();
		}
	}

	function promptQuota(
		e: MouseEvent,
		currentUsername: string,
		currentQuotaBytes: number,
		formElement: HTMLFormElement
	) {
		e.preventDefault();
		const currentGB = (currentQuotaBytes / (1024 * 1024 * 1024)).toFixed(1);
		const newQuota = prompt(t('admin.users.promptQuota', { username: currentUsername }), currentGB);
		if (newQuota !== null && newQuota.trim() !== '') {
			const num = parseFloat(newQuota);
			if (!isNaN(num) && num >= 0) {
				const input = formElement.querySelector('input[name="quotaGB"]') as HTMLInputElement;
				input.value = num.toString();
				formElement.requestSubmit();
			} else {
				alert(t('admin.users.quotaInvalidAlert'));
			}
		}
	}
</script>

<section class="tab-section">
	<!-- RETOUR VISUEL APRÈS ACTION -->
	{#if feedbackMessage}
		<Alert
			variant={feedbackType}
			dismissible
			onDismiss={() => (feedbackMessage = null)}
			class="users-feedback"
		>
			{feedbackMessage}
		</Alert>
	{/if}

	<!-- FORMULAIRE TECHNIQUE POUR LES ACTIONS DU MENU -->
	<form
		bind:this={hiddenActionForm}
		method="POST"
		action={targetActionUrl}
		{@attach enhance(() => {
			return async ({ result, update }) => {
				if (result.type === 'success') {
					const resData = result.data as { message?: string } | undefined;
					feedbackMessage = resData?.message || t('admin.users.actionSuccessFallback');
					feedbackType = 'success';
				} else if (result.type === 'failure') {
					const resData = result.data as { message?: string } | undefined;
					feedbackMessage = resData?.message || t('admin.users.actionErrorFallback');
					feedbackType = 'error';
				}
				await update();
			};
		})}
		class="hidden-form"
	>
		<input type="hidden" name="userId" value={selectedUserId} />
		<input type="hidden" name="role" value={selectedRole} />
	</form>

	<div class="section-toolbar">
		<input
			type="search"
			placeholder={t('admin.users.searchPlaceholder')}
			bind:value={userSearch}
			class="search-input"
		/>
		<span class="results-count">
			{t('admin.users.resultsCount', { count: filteredUsers.length })}
		</span>
	</div>

	<div class="table-container">
		<table class="admin-table">
			<thead>
				<tr>
					<th>{t('admin.users.colUser')}</th>
					<th>{t('admin.users.colStatus')}</th>
					<th>{t('admin.users.colQuota')}</th>
					<th>{t('admin.users.colInviter')}</th>
					<th class="actions-header">{t('admin.users.colActions')}</th>
				</tr>
			</thead>
			<tbody>
				{#each filteredUsers as u (u.id)}
					{const rowActions = $derived(getUserActions(u))}
					{const canEditMeta = $derived(canEditUserMeta(u))}
					<tr class={{ 'is-banned': u.isBanned }}>
						<td>
							{#if canEditMeta}
								<form method="POST" action="?/updateName" {@attach enhance()} class="inline-form">
									<input type="hidden" name="userId" value={u.id} />
									<input type="hidden" name="newName" value="" />
									<button
										type="button"
										class="link-btn"
										onclick={(e) =>
											promptRename(
												e,
												u.username || '',
												u.name || '',
												e.currentTarget.closest('form')!
											)}
										title={t('admin.users.editNameTitle')}
									>
										<strong>{u.username} ({u.name})</strong>
									</button>
								</form>
							{:else}
								<strong>{u.username} ({u.name})</strong>
							{/if}
							<br />
							<span class="sub-text">{u.email}</span>
							{#if u.role === 'owner'}
								<span class="badge badge-owner">{t('admin.users.badgeOwner')}</span>
							{:else if u.role === 'admin'}
								<span class="badge badge-admin">{t('admin.users.badgeAdmin')}</span>
							{/if}
						</td>
						<td>
							{#if u.isBanned}
								<span class="badge badge-banned">{t('admin.users.badgeBanned')}</span>
							{:else}
								<span class="badge badge-active">{t('admin.users.badgeActive')}</span>
							{/if}
						</td>
						<td>
							{#if canEditMeta}
								<form method="POST" action="?/updateQuota" {@attach enhance()} class="inline-form">
									<input type="hidden" name="userId" value={u.id} />
									<input type="hidden" name="quotaGB" value="" />
									<button
										type="button"
										class="link-btn"
										onclick={(e) =>
											promptQuota(
												e,
												u.username || '',
												u.storageQuotaBytes ?? 2147483648,
												e.currentTarget.closest('form')!
											)}
										title={t('admin.users.editQuotaTitle')}
									>
										<strong>
											{t('admin.users.quotaGbValue', {
												gb: ((u.storageQuotaBytes ?? 2147483648) / (1024 * 1024 * 1024)).toFixed(1)
											})}
										</strong>
									</button>
								</form>
							{:else}
								<strong>
									{t('admin.users.quotaGbValue', {
										gb: ((u.storageQuotaBytes ?? 2147483648) / (1024 * 1024 * 1024)).toFixed(1)
									})}
								</strong>
							{/if}
						</td>
						<td>
							{#if u.inviter}
								{formatUserHandle(u.inviter.username, page.url.host)}
							{:else}
								<span class="sub-text italic">{t('admin.users.inviterRoot')}</span>
							{/if}
						</td>
						<td class="actions-cell">
							{#if rowActions.length > 0}
								<div class="actions-wrapper">
									<ActionMenu actions={rowActions} />
								</div>
							{:else}
								<span class="sub-text">—</span>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	:global(.users-feedback) {
		margin-bottom: 16px;
	}

	.table-container {
		min-height: 280px;
		padding-bottom: 60px;
	}

	.is-banned td {
		background-color: var(--danger-soft);
		opacity: 0.85;
	}

	.inline-form {
		display: inline-block;
		margin: 0;
	}

	.link-btn {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		color: inherit;
		font: inherit;
	}

	.link-btn:hover strong {
		color: var(--accent-hover);
		text-decoration: underline;
	}

	.badge-owner {
		background: var(--danger-soft);
		color: var(--danger-text);
		margin-left: 6px;
	}

	.badge-admin {
		background: var(--info-soft);
		color: var(--accent-text);
		margin-left: 6px;
	}

	.actions-header,
	.actions-cell {
		width: 60px;
		padding-right: 16px;
	}

	.actions-wrapper {
		position: relative;
	}
</style>
