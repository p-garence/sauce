<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import '../app.css';
	import MediaEditorModal from '$lib/components/media-editor/MediaEditorModal.svelte';
	let { data, children } = $props();

	let instanceName = $derived(
		data.instanceSettings?.generalSettings?.instanceName?.trim() || 'Sauce et Ail'
	);

	onMount(() => {
		sessionStorage.setItem('app_navigated', 'false');
		if ('serviceWorker' in navigator) {
			navigator.serviceWorker.register('/service-worker.js').catch((err) => {
				console.error('[SW] Erreur enregistrement:', err);
			});
		}
	});

	afterNavigate(({ from }) => {
		if (from) {
			sessionStorage.setItem('app_navigated', 'true');
		}
	});
</script>

<svelte:head>
	<title>{instanceName}</title>
	<meta name="apple-mobile-web-app-title" content={instanceName} />
</svelte:head>

<MediaEditorModal />
{@render children()}
