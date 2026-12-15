<!--
  @component AdminAppearancePage
  @domain admin/appearance
  @description Page d'administration de l'apparence, packs d'icônes et émojis officiels de l'instance.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminAppearance from '$lib/components/admin/AdminAppearance.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Apparence et personnalisation</h1>
			<p class="page-desc">
				Configurez les packs d'icônes par défaut et la bibliothèque d'émojis officiels mis à
				disposition de tous les membres.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminAppearance
			instanceSettings={data.instanceSettings}
			publishedIconSets={data.publishedIconSets}
			publishedEmojiSets={data.publishedEmojiSets}
		/>
	</div>
</div>
