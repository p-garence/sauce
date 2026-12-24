<!--
  @component AdminStoragePage
  @domain admin/storage
  @description Page d'administration du stockage serveur, quotas de fichiers et détection d'orphelins.
-->
<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import AdminStorageTab from '#lib/components/admin/AdminStorageTab.svelte';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Stockage et médias</h1>
			<p class="page-desc">
				Surveillez l'occupation disque globale, gérez le plafond de stockage et purgez les médias
				orphelins.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminStorageTab serverStorage={data.serverStorage} orphans={data.orphans} {form} />
	</div>
</div>
