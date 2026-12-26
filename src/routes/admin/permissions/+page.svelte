<!--
  @component AdminPermissionsPage
  @domain admin/permissions
  @description Page de gestion de l'équipe d'administration et matrice simplifiée des droits d'accès.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { t } from '#lib/i18n/index.ts';
	import { isOwner } from '#lib/permissions/roles.ts';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	let userIsOwner = $derived(isOwner(data.sessionUser?.role));
	let memberQuery = $state('');
	let selectedMemberId = $state('');
	let busyUserId = $state<string | null>(null);
	let isPromoting = $state(false);

	let filteredEligibleMembers = $derived.by(() => {
		const q = memberQuery.trim().toLowerCase();
		if (!q) return data.eligibleMembers;
		return data.eligibleMembers.filter(
			(m) =>
				(m.username && m.username.toLowerCase().includes(q)) ||
				(m.name && m.name.toLowerCase().includes(q)) ||
				m.email.toLowerCase().includes(q)
		);
	});

	const permissionsMatrix = $derived([
		{
			id: 'moderation',
			label: t('admin.permissions.rowModeration'),
			detail: t('admin.permissions.rowModerationDetail'),
			owner: true,
			admin: true
		},
		{
			id: 'config',
			label: t('admin.permissions.rowConfig'),
			detail: t('admin.permissions.rowConfigDetail'),
			owner: true,
			admin: true
		},
		{
			id: 'network',
			label: t('admin.permissions.rowNetwork'),
			detail: t('admin.permissions.rowNetworkDetail'),
			owner: true,
			admin: true
		},
		{
			id: 'admins',
			label: t('admin.permissions.rowManageAdmins'),
			detail: t('admin.permissions.rowManageAdminsDetail'),
			owner: true,
			admin: false
		},
		{
			id: 'critical',
			label: t('admin.permissions.rowCritical'),
			detail: t('admin.permissions.rowCriticalDetail'),
			owner: true,
			admin: false
		}
	]);
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.permissions.pageTitle')}</h1>
			<p class="page-desc">{t('admin.permissions.pageDesc')}</p>
		</div>
	</header>

	<!-- COMPTEURS COMPACTS -->
	<div class="summary-bar">
		<span class="summary-pill">
			<span class="dot owner"></span>
			{t('admin.permissions.summaryOwner', { count: data.roleDistribution.owner })}
		</span>
		<span class="summary-pill">
			<span class="dot admin"></span>
			{t('admin.permissions.summaryAdmin', { count: data.roleDistribution.admin })}
		</span>
		<span class="summary-pill">
			<span class="dot user"></span>
			{t('admin.permissions.summaryMember', { count: data.roleDistribution.user })}
		</span>
	</div>

	{#if form?.message}
		<Alert variant={form.success ? 'success' : 'error'}>
			{form.message}
		</Alert>
	{/if}

	<!-- ÉQUIPE D'ADMINISTRATION -->
	<section class="panel-card">
		<div class="panel-header">
			<h2>{t('admin.permissions.teamTitle')}</h2>
			{#if !userIsOwner}
				<span class="info-tag">{t('admin.permissions.ownerOnlyTag')}</span>
			{/if}
		</div>

		{#if userIsOwner}
			<form
				method="POST"
				action="?/promoteAdmin"
				class="add-admin-form"
				{@attach enhance(() => {
					isPromoting = true;
					return async ({ update, result }) => {
						await update();
						if (result.type === 'success') {
							selectedMemberId = '';
							memberQuery = '';
						}
						isPromoting = false;
					};
				})}
			>
				<input
					type="search"
					class="search-input"
					placeholder={t('admin.permissions.searchMemberPlaceholder')}
					bind:value={memberQuery}
				/>
				<select
					name="userId"
					class="member-select"
					bind:value={selectedMemberId}
					disabled={filteredEligibleMembers.length === 0 || isPromoting}
					required
				>
					<option value="" disabled>
						{filteredEligibleMembers.length === 0
							? t('admin.permissions.noEligibleMembers')
							: t('admin.permissions.selectMemberPlaceholder')}
					</option>
					{#each filteredEligibleMembers as member (member.id)}
						<option value={member.id}>
							@{member.username || member.email} ({member.name || member.email})
						</option>
					{/each}
				</select>
				<button type="submit" class="btn-primary" disabled={!selectedMemberId || isPromoting}>
					{isPromoting ? t('admin.permissions.addingAdmin') : t('admin.permissions.addAdminButton')}
				</button>
			</form>
		{/if}

		<div class="staff-list">
			{#each data.staffUsers as staff (staff.id)}
				<div class="staff-row">
					<div class="staff-identity">
						<Avatar
							src={staff.image}
							name={staff.name}
							username={staff.username}
							alt={staff.username || 'Admin'}
							size="36px"
						/>
						<div class="staff-meta">
							<div class="staff-name-line">
								<strong>{staff.name || staff.username}</strong>
								{#if staff.username}
									<span class="staff-handle">@{staff.username}</span>
								{/if}
								<span class={['role-badge', staff.role === 'owner' ? 'owner' : 'admin']}>
									{staff.role === 'owner'
										? t('admin.permissions.roleOwner')
										: t('admin.permissions.roleAdmin')}
								</span>
							</div>
							<span class="staff-email">{staff.email}</span>
						</div>
					</div>

					{#if userIsOwner && staff.role === 'admin'}
						<form
							method="POST"
							action="?/revokeAdmin"
							{@attach enhance(({ cancel }) => {
								if (
									!confirm(
										t('admin.users.confirmRevokeAdmin', {
											user: staff.username || staff.name || staff.email
										})
									)
								) {
									cancel();
									return;
								}
								busyUserId = staff.id;
								return async ({ update }) => {
									await update();
									busyUserId = null;
								};
							})}
						>
							<input type="hidden" name="userId" value={staff.id} />
							<button type="submit" class="btn-revoke" disabled={busyUserId === staff.id}>
								{t('admin.permissions.revokeButton')}
							</button>
						</form>
					{/if}
				</div>
			{/each}
		</div>
	</section>

	<!-- MATRICE SIMPLIFIÉE DES DROITS -->
	<section class="panel-card">
		<div class="panel-header">
			<h2>{t('admin.permissions.matrixTitle')}</h2>
		</div>

		<div class="table-container">
			<table class="permissions-table">
				<thead>
					<tr>
						<th>{t('admin.permissions.colCapability')}</th>
						<th class="col-center">{t('admin.permissions.colOwner')}</th>
						<th class="col-center">{t('admin.permissions.colAdmin')}</th>
					</tr>
				</thead>
				<tbody>
					{#each permissionsMatrix as perm (perm.id)}
						<tr>
							<td>
								<div class="perm-label">{perm.label}</div>
								<div class="perm-detail">{perm.detail}</div>
							</td>
							<td class="col-center">
								<span class="check-allowed" title={t('admin.permissions.allowedTitle')}>✓</span>
							</td>
							<td class="col-center">
								{#if perm.admin}
									<span class="check-allowed" title={t('admin.permissions.allowedTitle')}>✓</span>
								{:else}
									<span class="check-denied" title={t('admin.permissions.deniedTitle')}>—</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
</div>

<style>
	.admin-page {
		gap: 20px;
		max-width: 900px;
	}

	.summary-bar {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.summary-pill {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		border-radius: var(--radius-full);
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}
	.dot.owner {
		background: var(--danger);
	}
	.dot.admin {
		background: var(--accent);
	}
	.dot.user {
		background: var(--text-faint);
	}

	.panel-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}

	.panel-header h2 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.info-tag {
		font-size: 0.75rem;
		font-weight: 600;
		background: var(--bg-subtle);
		color: var(--text-muted);
		padding: 4px 10px;
		border-radius: var(--radius-full);
	}

	.add-admin-form {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		padding: 12px;
		background: var(--bg-page);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}

	.search-input,
	.member-select {
		padding: 8px 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg-surface);
		color: var(--text-primary);
		font-size: 0.88rem;
	}

	.search-input {
		flex: 1 1 160px;
	}

	.member-select {
		flex: 2 1 220px;
	}

	.staff-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.staff-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px;
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
		background: var(--bg-page);
		flex-wrap: wrap;
	}

	.staff-identity {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.staff-meta {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.staff-name-line {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		font-size: 0.92rem;
		color: var(--text-primary);
	}

	.staff-handle,
	.staff-email {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.role-badge {
		font-size: 0.72rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 2px 8px;
		border-radius: var(--radius-xs);
	}
	.role-badge.owner {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
	.role-badge.admin {
		background: var(--info-soft);
		color: var(--accent-text);
	}

	.btn-revoke {
		padding: 6px 12px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--danger-border);
		background: var(--bg-surface);
		color: var(--danger-hover);
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-revoke:hover:not(:disabled) {
		background: var(--danger-soft);
	}

	.btn-revoke:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.table-container {
		overflow-x: auto;
	}

	.permissions-table {
		width: 100%;
		border-collapse: collapse;
		text-align: left;
		font-size: 0.88rem;
	}

	.permissions-table th {
		padding: 10px 12px;
		border-bottom: 2px solid var(--border-default);
		color: var(--text-muted);
		font-size: 0.78rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.permissions-table td {
		padding: 12px;
		border-bottom: 1px solid var(--border-subtle);
		vertical-align: middle;
	}

	.permissions-table tr:last-child td {
		border-bottom: none;
	}

	.perm-label {
		font-weight: 600;
		color: var(--text-primary);
	}

	.perm-detail {
		font-size: 0.8rem;
		color: var(--text-muted);
		margin-top: 2px;
	}

	.col-center {
		text-align: center;
		width: 110px;
	}

	.check-allowed {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--success-soft);
		color: var(--success-text);
		font-weight: 700;
	}

	.check-denied {
		color: var(--border-strong);
		font-weight: 600;
	}
</style>
