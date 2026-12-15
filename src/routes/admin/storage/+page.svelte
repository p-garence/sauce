<!--
  @component AdminStoragePage
  @domain admin/storage
  @description Page d'administration du stockage serveur, quotas de fichiers et détection d'orphelins.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminStorageTab from '$lib/components/admin/AdminStorageTab.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Stockage et médias</h1>
			<p class="page-desc">
				Surveillez l'occupation disque globale, analysez la répartition des fichiers et purgez les
				médias orphelins.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminStorageTab serverStorage={data.serverStorage} orphans={data.orphans} />
	</div>
</div>
