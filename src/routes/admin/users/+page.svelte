<!--
  @component AdminUsersPage
  @domain admin/users
  @description Page de gestion des membres de l'instance (rôles, statut, quotas, clés d'invitation).
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminUsersTab from '#lib/components/admin/AdminUsersTab.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.users.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.users.pageDesc', { count: data.users.length })}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminUsersTab
			users={data.users}
			currentUserId={data.currentUserId}
			currentUserRole={data.currentUserRole}
		/>
	</div>
</div>

<style>
	.page-body {
		padding: 20px;
	}
</style>
