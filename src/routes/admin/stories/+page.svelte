<!--
  @component AdminStoriesPage
  @domain admin/stories
  @description Page de modération des stories de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminStoriesTab from '$lib/components/admin/AdminStoriesTab.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Modération des stories</h1>
			<p class="page-desc">
				Surveillez et modérez les stories éphémères de l'instance ({data.totalStories} stories actives
				ou archivées).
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
