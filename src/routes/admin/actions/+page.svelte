<!--
  @component AdminActionsPage
  @domain admin/actions
  @description Page des actions globales, maintenance et générateurs de données de démonstration.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminGlobalActionsTab from '#lib/components/admin/AdminGlobalActionsTab.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.actions.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.actions.pageDesc')}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminGlobalActionsTab stats={data.stats} />
	</div>
</div>
