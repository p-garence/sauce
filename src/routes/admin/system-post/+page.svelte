<!--
  @component AdminSystemPostPage
  @domain admin/system-post
  @description Page de publication d'annonces officielles et posts système avec diffusion Web Push.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminSystemPost from '#lib/components/admin/AdminSystemPost.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.systemPost.pageTitle')}</h1>
			<p class="page-desc">
				{t('admin.systemPost.pageDesc')}
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminSystemPost trendingTags={data.trendingTags} />
	</div>
</div>
