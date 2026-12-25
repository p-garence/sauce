<script lang="ts">
	import { tick } from 'svelte';
	import SettingsGeneral from '#lib/components/settings/SettingsGeneral.svelte';
	import TopNav from '#lib/components/navigation/TopNav.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { IconId, UserFeed } from '#lib/types/index.ts';
	import { page } from '$app/state';
	import { t } from '#lib/i18n/index.ts';
	import '#lib/styles/settings.css';

	const tabLoaders = {
		personalization: () => import('#lib/components/settings/SettingsPersonalization.svelte'),
		privacy: () => import('#lib/components/settings/SettingsPrivacy.svelte'),
		feeds: () => import('#lib/components/settings/SettingsFeeds.svelte'),
		algorithms: () => import('#lib/components/settings/SettingsAlgorithms.svelte'),
		referral: () => import('#lib/components/settings/SettingsReferral.svelte'),
		notifications: () => import('#lib/components/settings/SettingsNotifications.svelte'),
		media: () => import('#lib/components/settings/SettingsMedia.svelte'),
		groups: () => import('#lib/components/settings/SettingsGroups.svelte'),
		icons: () => import('#lib/components/settings/SettingsIcons.svelte'),
		emojis: () => import('#lib/components/settings/SettingsEmojis.svelte'),
		instance: () => import('#lib/components/settings/SettingsInstance.svelte')
	} as const;

	const tabPromiseCache: Partial<Record<keyof typeof tabLoaders, Promise<unknown>>> = {};
	function loadTab<K extends keyof typeof tabLoaders>(key: K): ReturnType<(typeof tabLoaders)[K]> {
		let cached = tabPromiseCache[key];
		if (!cached) {
			cached = tabLoaders[key]();
			tabPromiseCache[key] = cached;
		}
		return cached as ReturnType<(typeof tabLoaders)[K]>;
	}

	let { data, form } = $props();
	let activeTab = $state(page.url.searchParams.get('tab') || 'general');
	let tabsNavRef = $state<HTMLElement | null>(null);
	let canScrollLeft = $state(false);
	let canScrollRight = $state(false);

	function updateScrollIndicators() {
		if (!tabsNavRef) return;
		const { scrollLeft, scrollWidth, clientWidth } = tabsNavRef;
		canScrollLeft = scrollLeft > 4;
		canScrollRight = scrollLeft + clientWidth < scrollWidth - 4;
	}

	async function centerActiveTab(smooth = true) {
		await tick();
		if (!tabsNavRef) return;
		const activeBtn = tabsNavRef.querySelector<HTMLElement>('.tab-btn.active');
		if (activeBtn) {
			activeBtn.scrollIntoView({
				behavior: smooth ? 'smooth' : 'auto',
				inline: 'center',
				block: 'nearest'
			});
		}
		updateScrollIndicators();
	}

	// Synchronise automatiquement l'onglet actif quand le paramètre d'URL change
	$effect(() => {
		const paramTab = page.url.searchParams.get('tab');
		if (paramTab && tabs.some((t) => t.id === paramTab)) {
			activeTab = paramTab;
		}
	});

	// Met à jour les indicateurs de défilement au montage et lors du redimensionnement
	$effect(() => {
		if (!tabsNavRef) return;
		centerActiveTab(false);
		const onResize = () => updateScrollIndicators();
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	});

	function selectTab(tabId: string) {
		activeTab = tabId;
		centerActiveTab(true);
		if (typeof window !== 'undefined' && window.scrollY > 80) {
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	export const snapshot = {
		capture: () => activeTab,
		restore: (value: string) => {
			activeTab = value;
		}
	};

	const hasStoreAlgorithms = $derived((data.storeAlgorithms?.length ?? 0) > 0);

	const tabs = $derived.by((): { id: string; label: string; iconId: IconId }[] => [
		{ id: 'general', label: t('settings.tabs.general'), iconId: 'nav.settings' },
		{ id: 'personalization', label: t('settings.tabs.personalization'), iconId: 'status.palette' },
		{ id: 'privacy', label: t('settings.tabs.privacy'), iconId: 'status.lock' },
		{ id: 'groups', label: t('settings.tabs.groups'), iconId: 'status.users' },
		{ id: 'feeds', label: t('settings.tabs.feeds'), iconId: 'nav.feed' },
		...(hasStoreAlgorithms
			? [
					{
						id: 'algorithms' as const,
						label: t('settings.tabs.algorithms'),
						iconId: 'nav.explore' as IconId
					}
				]
			: []),
		{ id: 'referral', label: t('settings.tabs.referral'), iconId: 'status.users' },
		{ id: 'notifications', label: t('settings.tabs.notifications'), iconId: 'nav.notifications' },
		{ id: 'media', label: t('settings.tabs.media'), iconId: 'media.image' },
		{ id: 'icons', label: t('settings.tabs.icons'), iconId: 'status.palette' },
		{ id: 'emojis', label: t('settings.tabs.emojis'), iconId: 'status.tag' },
		{ id: 'instance', label: t('settings.tabs.instance'), iconId: 'status.server' }
	]);
</script>

<div class="settings-container">
	<TopNav title={t('settings.tabs.pageTitle')} />

	<div
		class={[
			'tabs-nav-wrapper',
			{ 'can-scroll-left': canScrollLeft, 'can-scroll-right': canScrollRight }
		]}
	>
		<nav
			class="tabs-nav"
			aria-label={t('settings.tabs.navAria')}
			bind:this={tabsNavRef}
			onscroll={updateScrollIndicators}
		>
			{#each tabs as tab (tab.id)}
				<button
					type="button"
					class={['tab-btn', { active: activeTab === tab.id }]}
					aria-current={activeTab === tab.id ? 'page' : undefined}
					onclick={() => selectTab(tab.id)}
				>
					<span class="tab-icon"><Icon name={tab.iconId} size={17} /></span>
					<span class="tab-label">{tab.label}</span>
				</button>
			{/each}
		</nav>
	</div>

	{#key activeTab}
		<main class="tab-content">
			{#if activeTab === 'general'}
				<SettingsGeneral user={data.user} {form} />
			{:else if activeTab === 'personalization'}
				{#await loadTab('personalization') then { default: SettingsPersonalization }}
					<SettingsPersonalization user={data.user} />
				{/await}
			{:else if activeTab === 'privacy'}
				{#await loadTab('privacy') then { default: SettingsPrivacy }}
					<SettingsPrivacy
						user={data.user}
						groups={data.userGroups}
						blockedUsers={data.blockedUsers}
						revokedExternalCommentsCount={data.revokedExternalCommentsCount}
						{form}
					/>
				{/await}
			{:else if activeTab === 'feeds'}
				{#await loadTab('feeds') then { default: SettingsFeeds }}
					<SettingsFeeds
						feeds={data.feeds as UserFeed[]}
						groups={data.userGroups}
						trendingTags={data.trendingTags}
						storeAlgorithms={data.storeAlgorithms}
						{form}
					/>
				{/await}
			{:else if activeTab === 'algorithms' && hasStoreAlgorithms}
				{#await loadTab('algorithms') then { default: SettingsAlgorithms }}
					<SettingsAlgorithms
						consentLevel={data.user.consentLevel}
						storeAlgorithms={data.storeAlgorithms}
						feeds={data.feeds as UserFeed[]}
						{form}
					/>
				{/await}
			{:else if activeTab === 'referral'}
				{#await loadTab('referral') then { default: SettingsReferral }}
					<SettingsReferral maxInvites={data.user.maxInvites} keys={data.keys} {form} />
				{/await}
			{:else if activeTab === 'notifications'}
				{#await loadTab('notifications') then { default: SettingsNotifications }}
					<SettingsNotifications user={data.user} />
				{/await}
			{:else if activeTab === 'media'}
				{#await loadTab('media') then { default: SettingsMedia }}
					<SettingsMedia
						mediaUsage={data.mediaUsage}
						currentUser={data.user}
						userGroups={data.userGroups}
					/>
				{/await}
			{:else if activeTab === 'groups'}
				{#await loadTab('groups') then { default: SettingsGroups }}
					<SettingsGroups groups={data.userGroups} />
				{/await}
			{:else if activeTab === 'icons'}
				{#await loadTab('icons') then { default: SettingsIcons }}
					<SettingsIcons />
				{/await}
			{:else if activeTab === 'emojis'}
				{#await loadTab('emojis') then { default: SettingsEmojis }}
					<SettingsEmojis />
				{/await}
			{:else if activeTab === 'instance'}
				{#await loadTab('instance') then { default: SettingsInstance }}
					<SettingsInstance
						instanceSettings={data.instanceSettings}
						instanceOverview={data.instanceOverview}
						movedToHandle={data.user.movedToHandle}
						authorizedMoveFromHandle={data.user.authorizedMoveFromHandle}
					/>
				{/await}
			{/if}
		</main>
	{/key}
</div>

<style>
	.settings-container {
		padding: var(--space-4, 16px);
		width: 100%;
	}

	/* NAVIGATION - MOBILE FIRST (Barre horizontale scrollable avec fondu sur les bords) */
	.tabs-nav-wrapper {
		position: sticky;
		top: 0;
		z-index: 20;
		margin: 0 calc(var(--space-4, 16px) * -1) 20px;
		padding: 10px var(--space-4, 16px);
		background: var(--bg-page);
		border-bottom: 1px solid var(--border-default);
	}

	.tabs-nav-wrapper::before,
	.tabs-nav-wrapper::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 1px;
		width: 36px;
		pointer-events: none;
		z-index: 2;
		opacity: 0;
		transition: opacity 0.2s ease;
	}

	.tabs-nav-wrapper::before {
		left: 0;
		background: linear-gradient(to right, var(--bg-page) 25%, transparent);
	}

	.tabs-nav-wrapper::after {
		right: 0;
		background: linear-gradient(to left, var(--bg-page) 25%, transparent);
	}

	.tabs-nav-wrapper.can-scroll-left::before {
		opacity: 1;
	}

	.tabs-nav-wrapper.can-scroll-right::after {
		opacity: 1;
	}

	.tabs-nav {
		display: flex;
		flex-direction: row;
		flex-wrap: nowrap;
		gap: 8px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		-webkit-overflow-scrolling: touch;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
	}

	.tabs-nav::-webkit-scrollbar {
		display: none;
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		flex: 0 0 auto;
		padding: 9px 14px;
		border: 1px solid var(--border-default);
		background: var(--bg-page);
		border-radius: var(--radius-full);
		font-weight: 600;
		font-size: 0.9rem;
		color: var(--text-secondary);
		white-space: nowrap;
		scroll-snap-align: center;
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			color 0.15s ease,
			border-color 0.15s ease,
			box-shadow 0.15s ease;
	}

	.tab-btn.active {
		background: var(--bg-inverted);
		border-color: var(--bg-inverted);
		color: var(--text-on-inverted);
		box-shadow: var(--shadow-sm);
	}

	.tab-icon {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
	}

	.tab-content {
		animation: ui-fade-slide-in 0.18s ease-out;
	}

	/* NAVIGATION - DESKTOP / TABLETTE (Grille horizontale complète) */
	@media (min-width: 640px) {
		.tabs-nav-wrapper {
			position: static;
			margin: 0 0 24px;
			padding: 0;
			background: transparent;
			border-bottom: none;
		}

		.tabs-nav-wrapper::before,
		.tabs-nav-wrapper::after {
			display: none;
		}

		.tabs-nav {
			flex-wrap: wrap;
			overflow-x: visible;
			background: var(--bg-page);
			padding: 8px;
			border-radius: var(--radius-lg);
		}

		.tab-btn {
			flex: 1 1 auto;
			border: none;
			background: transparent;
			padding: 10px 16px;
			border-radius: var(--radius-md);
			font-size: 0.95rem;
		}

		.tab-btn.active {
			background: var(--bg-surface);
			color: var(--text-primary);
			box-shadow: var(--shadow-sm);
		}
	}
</style>
