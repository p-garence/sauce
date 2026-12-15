<!--
  @component AdminUsersPage
  @domain admin/users
  @description Page de gestion des membres de l'instance (rôles, statut, quotas, clés d'invitation).
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminUsersTab from '$lib/components/admin/AdminUsersTab.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Gestion des utilisateurs</h1>
			<p class="page-desc">
				Administrez les comptes de l'instance ({data.users.length} membres) : modération, rôles, quotas
				de stockage et parrainage.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminUsersTab users={data.users} currentUserId={data.currentUserId} />
	</div>
</div>

<style>
	.page-body {
		padding: 20px;
	}
</style>
