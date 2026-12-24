<script lang="ts">
	import { tick } from 'svelte';
	import SettingsGeneral from '#lib/components/settings/SettingsGeneral.svelte';
	import SettingsReferral from '#lib/components/settings/SettingsReferral.svelte';
	import SettingsFeeds from '#lib/components/settings/SettingsFeeds.svelte';
	import SettingsAlgorithms from '#lib/components/settings/SettingsAlgorithms.svelte';
	import SettingsPrivacy from '#lib/components/settings/SettingsPrivacy.svelte';
	import SettingsNotifications from '#lib/components/settings/SettingsNotifications.svelte';
	import SettingsMedia from '#lib/components/settings/SettingsMedia.svelte';
	import SettingsIcons from '#lib/components/settings/SettingsIcons.svelte';
	import SettingsEmojis from '#lib/components/settings/SettingsEmojis.svelte';
	import SettingsInstance from '#lib/components/settings/SettingsInstance.svelte';
	import TopNav from '#lib/components/navigation/TopNav.svelte';
	import SettingsGroups from '#lib/components/settings/SettingsGroups.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { IconId, UserFeed } from '#lib/types/index.ts';
	import { page } from '$app/state';
	import '#lib/styles/settings.css';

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
		{ id: 'general', label: 'Général', iconId: 'nav.settings' },
		{ id: 'privacy', label: 'Vie Privée', iconId: 'status.lock' },
		{ id: 'groups', label: 'Groupes', iconId: 'status.users' },
		{ id: 'feeds', label: 'Flux', iconId: 'nav.feed' },
		...(hasStoreAlgorithms
			? [{ id: 'algorithms' as const, label: 'Algorithmes', iconId: 'nav.explore' as IconId }]
			: []),
		{ id: 'referral', label: 'Parrainage', iconId: 'status.users' },
		{ id: 'notifications', label: 'Notifications', iconId: 'nav.notifications' },
		{ id: 'media', label: 'Médias', iconId: 'media.image' },
		{ id: 'icons', label: 'Icônes', iconId: 'status.palette' },
		{ id: 'emojis', label: 'Emojis', iconId: 'status.tag' },
		{ id: 'instance', label: 'Instance', iconId: 'status.server' }
	]);
</script>

<div class="settings-container">
	<TopNav title="Paramètres" />

	<div
		class={[
			'tabs-nav-wrapper',
			{ 'can-scroll-left': canScrollLeft, 'can-scroll-right': canScrollRight }
		]}
	>
		<nav
			class="tabs-nav"
			aria-label="Sections des paramètres"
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
			{:else if activeTab === 'privacy'}
				<SettingsPrivacy
					user={data.user}
					groups={data.userGroups}
					blockedUsers={data.blockedUsers}
					revokedExternalCommentsCount={data.revokedExternalCommentsCount}
					{form}
				/>
			{:else if activeTab === 'feeds'}
				<SettingsFeeds
					feeds={data.feeds as UserFeed[]}
					groups={data.userGroups}
					trendingTags={data.trendingTags}
					storeAlgorithms={data.storeAlgorithms}
					{form}
				/>
			{:else if activeTab === 'algorithms' && hasStoreAlgorithms}
				<SettingsAlgorithms
					consentLevel={data.user.consentLevel}
					storeAlgorithms={data.storeAlgorithms}
					feeds={data.feeds as UserFeed[]}
					{form}
				/>
			{:else if activeTab === 'referral'}
				<SettingsReferral maxInvites={data.user.maxInvites} keys={data.keys} {form} />
			{:else if activeTab === 'notifications'}
				<SettingsNotifications user={data.user} />
			{:else if activeTab === 'media'}
				<SettingsMedia
					mediaUsage={data.mediaUsage}
					currentUser={data.user}
					userGroups={data.userGroups}
				/>
			{:else if activeTab === 'groups'}
				<SettingsGroups groups={data.userGroups} />
			{:else if activeTab === 'icons'}
				<SettingsIcons />
			{:else if activeTab === 'emojis'}
				<SettingsEmojis />
			{:else if activeTab === 'instance'}
				<SettingsInstance
					instanceSettings={data.instanceSettings}
					instanceOverview={data.instanceOverview}
					movedToHandle={data.user.movedToHandle}
					authorizedMoveFromHandle={data.user.authorizedMoveFromHandle}
				/>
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
		background: var(--bg-page, #ffffff);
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
		background: linear-gradient(to right, var(--bg-page, #ffffff) 25%, transparent);
	}

	.tabs-nav-wrapper::after {
		right: 0;
		background: linear-gradient(to left, var(--bg-page, #ffffff) 25%, transparent);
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
		border-radius: 999px;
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
		background: #1a1a1a;
		border-color: #1a1a1a;
		color: white;
		box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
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
			background: #f8f9fa;
			padding: 8px;
			border-radius: 12px;
		}

		.tab-btn {
			flex: 1 1 auto;
			border: none;
			background: transparent;
			padding: 10px 16px;
			border-radius: 8px;
			font-size: 0.95rem;
		}

		.tab-btn.active {
			background: var(--bg-surface);
			color: var(--text-primary);
			box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
		}
	}
</style>
