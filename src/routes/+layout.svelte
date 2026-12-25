<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import '../app.css';
	import '#lib/client/stores/theme.svelte.ts';
	import { i18nStore } from '#lib/i18n/index.ts';
	import { mediaEditor } from '#lib/client/stores/mediaEditorState.svelte.ts';
	import { getInstanceIconUrls } from '#lib/utils/instanceIcon.ts';

	let mediaEditorModalPromise: Promise<
		typeof import('#lib/components/media-editor/MediaEditorModal.svelte')
	> | null = null;
	function loadMediaEditorModal() {
		return (mediaEditorModalPromise ??=
			import('#lib/components/media-editor/MediaEditorModal.svelte'));
	}
	let { data, children } = $props();

	// Hydratation synchrone immédiate (avant le premier rendu) pour zéro FOUC et zéro mismatch SSR
	// svelte-ignore state_referenced_locally
	if (data.locale && data.i18nMessages) {
		i18nStore.hydrate(data.locale, data.i18nMessages, data.i18nFallbackMessages);
	}

	$effect(() => {
		if (data.locale && data.i18nMessages) {
			i18nStore.hydrate(data.locale, data.i18nMessages, data.i18nFallbackMessages);
		}
	});

	let instanceName = $derived(
		data.instanceSettings?.generalSettings?.instanceName?.trim() || 'Sauce et Ail'
	);
	let iconUrls = $derived(
		getInstanceIconUrls(data.instanceSettings?.generalSettings?.instanceIconUrl)
	);

	onMount(() => {
		sessionStorage.setItem('app_navigated', 'false');
		if ('serviceWorker' in navigator) {
			navigator.serviceWorker.register('/service-worker.js', { type: 'module' }).catch((err) => {
				console.error('[SW] Erreur enregistrement:', err);
			});
		}
	});

	afterNavigate(({ from, shallow, type }) => {
		if (shallow && type === 'goto') return;

		if (from) {
			sessionStorage.setItem('app_navigated', 'true');
		}
	});
</script>

<svelte:head>
	<title>{instanceName}</title>
	<meta name="apple-mobile-web-app-title" content={instanceName} />
	<link rel="icon" type={iconUrls.faviconType} href={iconUrls.faviconHref} />
	<link rel="apple-touch-icon" href={iconUrls.appleTouchIconHref} />
</svelte:head>

{#if mediaEditor.currentFile}
	{#await loadMediaEditorModal() then { default: MediaEditorModal }}
		<MediaEditorModal />
	{/await}
{/if}
{@render children()}
