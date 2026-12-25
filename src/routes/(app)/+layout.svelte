<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { onMount, onDestroy, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { globalStream } from '#lib/client/stores/globalStreamState.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import GlobalToastContainer from '#lib/components/ui/GlobalToastContainer.svelte';
	import { iconTheme } from '#lib/client/stores/iconTheme.svelte.ts';
	import { emojiStore } from '#lib/client/stores/emojiStore.svelte.ts';
	import { themeStore } from '#lib/client/stores/theme.svelte.ts';
	import { t } from '#lib/i18n/index.ts';
	let { data, children } = $props();

	$effect(() => {
		const serverSet = data.activeIconSet;
		const defaultBuiltin = data.instanceSettings?.defaultIconPack || 'lucide';
		untrack(() => {
			if (serverSet) {
				iconTheme.applyServerIconSet(serverSet);
			} else if (data.sessionUser) {
				if (iconTheme.pack !== 'sauce') {
					if (defaultBuiltin === 'original' || defaultBuiltin === 'lucide') {
						iconTheme.setPack(defaultBuiltin);
					} else {
						iconTheme.revertToDefault();
					}
				}
			}
		});
	});

	$effect(() => {
		const userId = data.sessionUser?.id;
		if (userId) {
			untrack(() => {
				globalStream.init(userId);
				void emojiStore.ensureLoaded();
			});
		}
	});

	$effect(() => {
		const sessionUser = data.sessionUser as {
			theme?: string;
			themeColors?: { accent?: string | null; bg?: string | null } | null;
		} | null;
		if (sessionUser) {
			const serverTheme = sessionUser.theme;
			const serverColors = sessionUser.themeColors;
			untrack(() => {
				themeStore.syncFromAccount(serverTheme, serverColors);
			});
		}
	});

	onMount(() => {
		if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
			const handleSwMessage = (event: MessageEvent) => {
				if (event.data?.type === 'NOTIFICATION_CLICK') {
					if (event.data.notificationId) {
						globalStream.markNotifAsReadById(event.data.notificationId);
					}
					if (event.data.entityId) {
						globalStream.markNotifsForEntityAsRead(event.data.entityId);
					}
					const target = event.data.rawUrl || event.data.url;
					if (target) {
						goto(target);
					}
				}
			};
			navigator.serviceWorker.addEventListener('message', handleSwMessage);
			return () => {
				navigator.serviceWorker.removeEventListener('message', handleSwMessage);
			};
		}
	});

	onDestroy(() => {
		globalStream.destroy();
	});

	let unreadMessagesCount = $derived(globalStream.unreadChatIds.length);

	let showMessageBadge = $derived(
		unreadMessagesCount > 0 && data.sessionUser?.notificationSettings?.message !== false
	);
</script>

<div class="app-layout">
	<main class="app-content">
		{@render children()}
	</main>

	<GlobalToastContainer />

	<nav class="bottom-nav">
		{#if data.sessionUser}
			<a
				href={resolve('flux')}
				class={['nav-item', { active: page.url.pathname === '/flux' }]}
				data-sveltekit-noscroll
				onclick={(e) => {
					if (page.url.pathname === '/flux' || page.url.pathname === '/flux/') {
						e.preventDefault();
						const currentScroll = window.scrollY || document.documentElement.scrollTop || 0;
						if (currentScroll > 40) {
							window.dispatchEvent(new CustomEvent('feed:scroll-top'));
						} else {
							window.dispatchEvent(new CustomEvent('feed:refresh-top'));
						}
					}
				}}
			>
				<span class="icon"><Icon name="nav.feed" size={24} /></span>
				<span class="label">{t('common.nav.feed')}</span>
			</a>
			<a
				href={resolve('publier')}
				class={['nav-item', { active: page.url.pathname === '/publier' }]}
			>
				<span class="icon"><Icon name="nav.publish" size={24} /></span>
				<span class="label">{t('common.nav.publish')}</span>
			</a>
			<a
				href={resolve('chat')}
				class={['nav-item', { active: page.url.pathname.startsWith('/chat') }]}
			>
				<div class="icon-container">
					<span class="icon"><Icon name="nav.chat" size={24} /></span>
					{#if showMessageBadge}
						<span class="badge" transition:fade={{ duration: 150 }}>{unreadMessagesCount}</span>
					{/if}
				</div>
				<span class="label">{t('common.nav.messages')}</span>
			</a>
			<a
				href={resolve('explorer')}
				class={['nav-item', { active: page.url.pathname === '/explorer' }]}
			>
				<span class="icon"><Icon name="nav.explore" size={24} /></span>
				<span class="label">{t('common.nav.explore')}</span>
			</a>
			<a
				href={resolve('parametres')}
				class={['nav-item', { active: page.url.pathname === '/parametres' }]}
			>
				<span class="icon"><Icon name="nav.settings" size={24} /></span>
				<span class="label">{t('common.nav.settings')}</span>
			</a>
		{:else}
			<a href={resolve('public')} class={['nav-item', { active: page.url.pathname === '/public' }]}>
				<span class="icon"><Icon name="nav.feed" size={22} /></span>
				<span class="label">{t('common.nav.publicFeed')}</span>
			</a>
			<a href={resolve('login')} class="nav-item">
				<span class="icon"><Icon name="status.lock" size={22} /></span>
				<span class="label">{t('common.nav.login')}</span>
			</a>
		{/if}
	</nav>
</div>

<style>
	.app-layout {
		/* Fallback pour les très vieux navigateurs */
		min-height: 100vh;
		/* S'ajuste dynamiquement à la barre d'URL mobile */
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
	}

	.app-content {
		flex: 1;
		padding-bottom: calc(var(--nav-height) + env(safe-area-inset-bottom, 0px));
		width: 100%;
		max-width: var(--max-content-width);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
	}

	.bottom-nav {
		position: fixed;
		bottom: 0;
		left: 0;
		width: 100%;
		/* Fallback de sécurité à 0px */
		padding-bottom: env(safe-area-inset-bottom, 0px);
		min-height: var(--nav-height);
		background: var(--bg-surface-glass);
		backdrop-filter: blur(10px);
		border-top: 1px solid var(--border-color);
		display: flex;
		justify-content: space-around;
		align-items: center;
		z-index: var(--z-nav);
	}

	:global(body.keyboard-open) .bottom-nav {
		display: none !important;
	}

	:global(body.keyboard-open) .app-content {
		padding-bottom: 0 !important;
	}

	/* Comportement Desktop : La barre reste en bas, mais s'aligne avec le contenu */
	@media (min-width: 640px) {
		.bottom-nav {
			left: 50%;
			transform: translateX(-50%);
			max-width: var(--max-content-width);
			border-left: 1px solid var(--border-color);
			border-right: 1px solid var(--border-color);
			border-radius: var(--space-4) var(--space-4) 0 0;
		}
	}

	.nav-item {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		text-decoration: none;
		padding: var(--space-2);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition: color 0.2s ease;
	}
	.icon-container {
		position: relative;
		display: inline-flex;
		margin-bottom: 2px;
	}

	.nav-item .icon {
		font-size: 1.5rem;
		margin-bottom: 2px;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.nav-item .label {
		font-size: 0.7rem;
		font-weight: 500;
	}

	.nav-item:hover,
	.nav-item.active {
		color: var(--text-default);
	}
	.badge {
		position: absolute;
		top: -4px;
		right: -8px;
		background: var(--danger);
		color: var(--text-on-accent);
		border-radius: 50px;
		padding: 2px 5px;
		font-size: 0.65rem;
		font-weight: bold;
		line-height: 1;
		border: 2px solid white;
	}
</style>
