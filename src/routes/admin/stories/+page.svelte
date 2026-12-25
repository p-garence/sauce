<!--
  @component AdminStoriesPage
  @domain admin/stories
  @description Page de modération des stories de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminStoriesTab from '#lib/components/admin/AdminStoriesTab.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.stories.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.stories.pageDesc', { count: data.totalStories })}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminStoriesTab
			initialStories={data.stories}
			initialCursor={data.storiesCursor}
			totalStories={data.totalStories}
		/>
	</div>
</div>

<style>
	.page-body {
		padding: 20px;
	}
</style>
