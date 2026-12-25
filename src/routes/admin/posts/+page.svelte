<!--
  @component AdminPostsPage
  @domain admin/posts
  @description Page de modération des publications de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminPostsTab from '#lib/components/admin/AdminPostsTab.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.posts.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.posts.pageDesc', { count: data.totalPosts })}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminPostsTab
			initialPosts={data.posts}
			initialCursor={data.postsCursor}
			totalPosts={data.totalPosts}
		/>
	</div>
</div>

<style>
	.page-body {
		padding: 20px;
	}
</style>
