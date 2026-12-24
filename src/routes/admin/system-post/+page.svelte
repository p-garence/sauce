<!--
  @component AdminSystemPostPage
  @domain admin/system-post
  @description Page de publication d'annonces officielles et posts système avec diffusion Web Push.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminSystemPost from '#lib/components/admin/AdminSystemPost.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Post système et notification globale</h1>
			<p class="page-desc">
				Rédigez un message officiel publié au nom du système et diffusé en temps réel par
				notification push à tous les membres.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminSystemPost trendingTags={data.trendingTags} />
	</div>
</div>
