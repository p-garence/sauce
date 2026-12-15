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
	import AdminGeneralSettings from '$lib/components/admin/settings/AdminGeneralSettings.svelte';
	import AdminPrivacySettings from '$lib/components/admin/settings/AdminPrivacySettings.svelte';
	import AdminPerformanceSettings from '$lib/components/admin/settings/AdminPerformanceSettings.svelte';
	import AdminMediaSettings from '$lib/components/admin/settings/AdminMediaSettings.svelte';
	import AdminDefaultsSettings from '$lib/components/admin/settings/AdminDefaultsSettings.svelte';
	import Alert from '$lib/components/ui/Alert.svelte';

	interface Props {
		data: PageData;
		form: ActionData;
	}

	let { data, form }: Props = $props();

	type SettingsTab = 'general' | 'privacy' | 'performance' | 'media' | 'defaults';
	let activeTab = $state<SettingsTab>('general');

	let instanceSettings = $derived(data.instanceSettings);
</script>

<div class="admin-page admin-settings-container">
	<header class="page-header">
		<div>
			<h1 class="page-title">Paramètres du serveur</h1>
			<p class="page-desc">
				Configuration en direct des constantes, quotas, limites et règles de visibilité de
				l'instance.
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
			class="tab-btn"
			class:active={activeTab === 'general'}
			onclick={() => (activeTab = 'general')}
		>
			Identité
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'privacy'}
			class="tab-btn"
			class:active={activeTab === 'privacy'}
			onclick={() => (activeTab = 'privacy')}
		>
			Confidentialité et accès
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'performance'}
			class="tab-btn"
			class:active={activeTab === 'performance'}
			onclick={() => (activeTab = 'performance')}
		>
			Performances et limites
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'media'}
			class="tab-btn"
			class:active={activeTab === 'media'}
			onclick={() => (activeTab = 'media')}
		>
			Médias et stockage
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'defaults'}
			class="tab-btn"
			class:active={activeTab === 'defaults'}
			onclick={() => (activeTab = 'defaults')}
		>
			Contenus par défaut
		</button>
	</div>

	<div class="tab-content">
		{#if activeTab === 'general'}
			<AdminGeneralSettings generalSettings={instanceSettings.generalSettings} />
		{:else if activeTab === 'privacy'}
			<AdminPrivacySettings privacySettings={instanceSettings.privacySettings} />
		{:else if activeTab === 'performance'}
			<AdminPerformanceSettings performanceSettings={instanceSettings.performanceSettings} />
		{:else if activeTab === 'media'}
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

	.tab-btn {
		background: none;
		border: none;
		padding: 10px 16px;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		margin-bottom: -4px;
		white-space: nowrap;
		transition:
			color 0.15s ease,
			border-color 0.15s ease;
	}

	.tab-btn:hover {
		color: var(--text-primary);
	}

	.tab-btn.active {
		color: var(--accent-hover);
		border-bottom-color: var(--accent-hover);
	}

	.tab-content {
		padding-top: 4px;
	}
</style>
