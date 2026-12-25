<!--
  @component AdminPermissionsPage
  @domain admin/permissions
  @description Page de gestion des permissions, rôles et privilèges d'accès de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();

	const permissionsMatrix = $derived([
		{
			id: 'moderation',
			category: t('admin.permissions.catModeration'),
			permissions: [
				{
					id: 'deletePosts',
					name: t('admin.permissions.permDeletePosts'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'deleteStories',
					name: t('admin.permissions.permDeleteStories'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'banMembers',
					name: t('admin.permissions.permBanMembers'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'systemPost',
					name: t('admin.permissions.permSystemPost'),
					owner: true,
					admin: true,
					user: false
				}
			]
		},
		{
			id: 'management',
			category: t('admin.permissions.catManagement'),
			permissions: [
				{
					id: 'generalAndDefaults',
					name: t('admin.permissions.permGeneralAndDefaults'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'federationAndAlgo',
					name: t('admin.permissions.permFederationAndAlgo'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'appearanceAndStorage',
					name: t('admin.permissions.permAppearanceAndStorage'),
					owner: true,
					admin: true,
					user: false
				},
				{
					id: 'memberQuotas',
					name: t('admin.permissions.permMemberQuotas'),
					owner: true,
					admin: true,
					user: false
				}
			]
		},
		{
			id: 'critical',
			category: t('admin.permissions.catCritical'),
			permissions: [
				{
					id: 'manageAdmins',
					name: t('admin.permissions.permManageAdmins'),
					owner: true,
					admin: false,
					user: false
				},
				{
					id: 'privacyAndLimits',
					name: t('admin.permissions.permPrivacyAndLimits'),
					owner: true,
					admin: false,
					user: false
				},
				{
					id: 'backups',
					name: t('admin.permissions.permBackups'),
					owner: true,
					admin: false,
					user: false
				},
				{
					id: 'updatesAndActions',
					name: t('admin.permissions.permUpdatesAndActions'),
					owner: true,
					admin: false,
					user: false
				}
			]
		}
	]);
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.permissions.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.permissions.pageDesc')}
			</p>
		</div>
	</header>

	<!-- RÉPARTITION DES RÔLES -->
	<div class="roles-summary-grid">
		<div class="role-card">
			<div class="role-badge owner">{t('admin.permissions.roleOwner')}</div>
			<div class="role-count">
				{t('admin.permissions.accountCount', { count: data.roleDistribution.owner })}
			</div>
			<p class="role-desc">
				{t('admin.permissions.roleOwnerDesc')}
			</p>
		</div>

		<div class="role-card">
			<div class="role-badge admin">{t('admin.permissions.roleAdmin')}</div>
			<div class="role-count">
				{t('admin.permissions.accountCount', { count: data.roleDistribution.admin })}
			</div>
			<p class="role-desc">
				{t('admin.permissions.roleAdminDesc')}
			</p>
		</div>

		<div class="role-card">
			<div class="role-badge user">{t('admin.permissions.roleUser')}</div>
			<div class="role-count">
				{t('admin.permissions.accountCount', { count: data.roleDistribution.user })}
			</div>
			<p class="role-desc">
				{t('admin.permissions.roleUserDesc')}
			</p>
		</div>
	</div>

	<!-- MATRICE DES DROITS -->
	<div class="matrix-card">
		<div class="matrix-header">
			<h2>{t('admin.permissions.matrixTitle')}</h2>
			<span class="info-tag">{t('admin.permissions.readOnlyTag')}</span>
		</div>

		<div class="table-container">
			<table class="permissions-table">
				<thead>
					<tr>
						<th>{t('admin.permissions.colCapability')}</th>
						<th class="col-center">{t('admin.permissions.colOwner')}</th>
						<th class="col-center">{t('admin.permissions.colAdmin')}</th>
						<th class="col-center">{t('admin.permissions.colMember')}</th>
					</tr>
				</thead>
				<tbody>
					{#each permissionsMatrix as section (section.id)}
						<tr class="section-row">
							<td colspan="4">{section.category}</td>
						</tr>
						{#each section.permissions as perm (perm.id)}
							<tr>
								<td class="perm-name">{perm.name}</td>
								<td class="col-center">
									{#if perm.owner}
										<span class="check-allowed" title={t('admin.permissions.allowedTitle')}>✓</span>
									{:else}
										<span class="check-denied" title={t('admin.permissions.deniedTitle')}>—</span>
									{/if}
								</td>
								<td class="col-center">
									{#if perm.admin}
										<span class="check-allowed" title={t('admin.permissions.allowedTitle')}>✓</span>
									{:else}
										<span class="check-denied" title={t('admin.permissions.deniedTitle')}>—</span>
									{/if}
								</td>
								<td class="col-center">
									{#if perm.user}
										<span class="check-allowed" title={t('admin.permissions.allowedTitle')}>✓</span>
									{:else}
										<span class="check-denied" title={t('admin.permissions.deniedTitle')}>—</span>
									{/if}
								</td>
							</tr>
						{/each}
					{/each}
				</tbody>
			</table>
		</div>
	</div>
</div>

<style>
	.admin-page {
		gap: 24px;
	}

	/* RÔLES */
	.roles-summary-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 16px;
	}

	.role-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.role-badge {
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		padding: 3px 8px;
		border-radius: var(--radius-xs);
		align-self: flex-start;
	}
	.role-badge.owner {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
	.role-badge.admin {
		background: var(--info-soft);
		color: var(--accent-text);
	}
	.role-badge.user {
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.role-count {
		font-size: 1.4rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.role-desc {
		margin: 0;
		font-size: 0.85rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	/* MATRICE */
	.matrix-card {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.matrix-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 12px;
	}

	.matrix-header h2 {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.info-tag {
		font-size: 0.75rem;
		font-weight: 600;
		background: var(--bg-subtle);
		color: var(--text-secondary);
		padding: 4px 10px;
		border-radius: var(--radius-sm);
	}

	.table-container {
		overflow-x: auto;
	}

	.permissions-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
		text-align: left;
	}

	.permissions-table th {
		padding: 10px 14px;
		font-weight: 600;
		color: var(--text-secondary);
		border-bottom: 2px solid var(--border-default);
		background: var(--bg-page);
	}

	.permissions-table td {
		padding: 12px 14px;
		border-bottom: 1px solid var(--border-subtle);
	}

	.section-row td {
		background: var(--bg-page);
		font-weight: 700;
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--text-muted);
		padding: 10px 14px;
	}

	.col-center {
		text-align: center;
		width: 120px;
	}

	.perm-name {
		color: var(--text-heading);
		font-weight: 500;
	}

	.check-allowed {
		color: var(--success-text);
		font-weight: bold;
		font-size: 1.1rem;
	}

	.check-denied {
		color: #cbd5e1;
		font-weight: bold;
	}
</style>
