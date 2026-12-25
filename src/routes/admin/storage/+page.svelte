<!--
  @component AdminStoragePage
  @domain admin/storage
  @description Page d'administration du stockage serveur, quotas de fichiers et détection d'orphelins.
-->
<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import AdminStorageTab from '#lib/components/admin/AdminStorageTab.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.storage.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.storage.pageDesc')}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminStorageTab serverStorage={data.serverStorage} orphans={data.orphans} {form} />
	</div>
</div>
