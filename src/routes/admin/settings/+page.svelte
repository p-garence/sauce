<!--
  @component AdminSettingsPage
  @domain admin
  @description Page d'administration centrale pour la configuration en direct de tous les paramètres du serveur et de l'instance.
  @responsibilities
    - Fournir une navigation par onglets sobres pour les 4 domaines de configuration.
    - Afficher les messages de confirmation d'action.
    - Déléguer l'édition à chaque sous-composant spécialisé.
-->
<script lang="ts">
	import type { PageData, ActionData } from './$types';
	import AdminGeneralSettings from '#lib/components/admin/settings/AdminGeneralSettings.svelte';
	import AdminPrivacySettings from '#lib/components/admin/settings/AdminPrivacySettings.svelte';
	import AdminPerformanceSettings from '#lib/components/admin/settings/AdminPerformanceSettings.svelte';
	import AdminMediaSettings from '#lib/components/admin/settings/AdminMediaSettings.svelte';
	import AdminDefaultsSettings from '#lib/components/admin/settings/AdminDefaultsSettings.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { t } from '#lib/i18n/index.ts';
	import { isOwner } from '#lib/permissions/roles.ts';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	type SettingsTab = 'general' | 'privacy' | 'performance' | 'media' | 'defaults';
	let activeTab = $state<SettingsTab>('general');

	let instanceSettings = $derived(data.instanceSettings);
	let userIsOwner = $derived(isOwner(data.sessionUser?.role));
</script>

<div class="admin-page admin-settings-container">
	<header class="page-header">
		<div>
			<h1 class="page-title">{t('admin.settings.title')}</h1>
			<p class="page-desc">
				{t('admin.settings.desc')}
			</p>
		</div>
	</header>

	{#if form?.message}
		<Alert variant={form.success ? 'success' : 'error'}>
			{form.message}
		</Alert>
	{/if}

	<div class="tabs-nav" role="tablist">
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'general'}
			class={['tab-btn', { active: activeTab === 'general' }]}
			onclick={() => (activeTab = 'general')}
		>
			{t('admin.settings.tabGeneral')}
		</button>
		{#if userIsOwner}
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'privacy'}
				class={['tab-btn', { active: activeTab === 'privacy' }]}
				onclick={() => (activeTab = 'privacy')}
			>
				{t('admin.settings.tabPrivacy')}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'performance'}
				class={['tab-btn', { active: activeTab === 'performance' }]}
				onclick={() => (activeTab = 'performance')}
			>
				{t('admin.settings.tabPerformance')}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'media'}
				class={['tab-btn', { active: activeTab === 'media' }]}
				onclick={() => (activeTab = 'media')}
			>
				{t('admin.settings.tabMedia')}
			</button>
		{/if}
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'defaults'}
			class={['tab-btn', { active: activeTab === 'defaults' }]}
			onclick={() => (activeTab = 'defaults')}
		>
			{t('admin.settings.tabDefaults')}
		</button>
	</div>

	<div class="tab-content">
		{#if activeTab === 'general'}
			<AdminGeneralSettings generalSettings={instanceSettings.generalSettings} />
		{:else if activeTab === 'privacy' && userIsOwner}
			<AdminPrivacySettings privacySettings={instanceSettings.privacySettings} />
		{:else if activeTab === 'performance' && userIsOwner}
			<AdminPerformanceSettings performanceSettings={instanceSettings.performanceSettings} />
		{:else if activeTab === 'media' && userIsOwner}
			<AdminMediaSettings mediaSettings={instanceSettings.mediaSettings} />
		{:else if activeTab === 'defaults'}
			<AdminDefaultsSettings contentDefaults={instanceSettings.contentDefaults} />
		{/if}
	</div>
</div>

<style>
	.admin-settings-container {
		max-width: 960px;
	}

	.tabs-nav {
		display: flex;
		gap: 8px;
		border-bottom: 2px solid var(--border-default);
		overflow-x: auto;
		padding-bottom: 2px;
	}

	.tab-content {
		padding-top: 4px;
	}
</style>
