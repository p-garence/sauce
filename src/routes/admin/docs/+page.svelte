<!--
  @component AdminDocsPage
  @domain admin/docs
  @description Page d'accès à la documentation technique d'administration et Wiki Dev.
-->
<script lang="ts">
	import AdminDocsTab from '#lib/components/admin/AdminDocsTab.svelte';
	import { t } from '#lib/i18n/index.ts';
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.docs.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.docs.pageDesc')}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminDocsTab />
	</div>
</div>
