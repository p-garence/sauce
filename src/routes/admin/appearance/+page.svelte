<!--
  @component AdminAppearancePage
  @domain admin/appearance
  @description Page d'administration de l'apparence, packs d'icônes et émojis officiels de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminAppearance from '#lib/components/admin/AdminAppearance.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.appearance.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.appearance.pageDesc')}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminAppearance instanceSettings={data.instanceSettings} />
	</div>
</div>
