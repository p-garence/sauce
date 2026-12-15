<!--
  @component AdminDocsPage
  @domain admin/docs
  @description Page d'accès à la documentation technique d'administration et Wiki Dev.
-->
<script lang="ts">
	import AdminDocsTab from '$lib/components/admin/AdminDocsTab.svelte';
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Documentation et architecture</h1>
			<p class="page-desc">
				Guides techniques d'exploitation, architecture du système et documentation interactive du
				Wiki Dev.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminDocsTab />
	</div>
</div>
