<!--
  @component AdminActionsPage
  @domain admin/actions
  @description Page des actions globales, maintenance et générateurs de données de démonstration.
-->
<script lang="ts">
	import type { PageData } from './$types';
	import AdminGlobalActionsTab from '$lib/components/admin/AdminGlobalActionsTab.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<div class="admin-page">
	<header class="page-header">
		<div>
			<h1 class="page-title">Actions globales et maintenance</h1>
			<p class="page-desc">
				Statistiques générales de l'instance et outils de génération de données de test pour le
				développement.
			</p>
		</div>
	</header>

	<div class="page-body">
		<AdminGlobalActionsTab stats={data.stats} />
	</div>
</div>
