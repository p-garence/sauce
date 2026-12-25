<script lang="ts">
	/**
	 * @component SettingsPersonalization
	 * @domain settings
	 * @description Onglet Personnalisation des paramètres : choix du thème (Système, Clair, Sombre) synchronisé en BDD et préférences de comportement (double touche pour aimer).
	 */

	import { enhance } from '$app/forms';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsToggle from './ui/SettingsToggle.svelte';
	import {
		normalizeThemePreference,
		themeStore,
		type ThemePreference
	} from '#lib/client/stores/theme.svelte.ts';
	import type { User } from '#lib/types/index.ts';

	let { user }: { user: User } = $props();

	// Thème (optimiste + synchronisé en BDD)
	let serverTheme = $derived(normalizeThemePreference(user.theme));
	let optTheme = $state<ThemePreference | null>(null);
	let activeTheme = $derived<ThemePreference>(optTheme ?? serverTheme);
	let themeFormRef = $state<HTMLFormElement | undefined>();

	const THEME_OPTIONS: {
		id: ThemePreference;
		label: string;
		desc: string;
		preview: 'system' | 'light' | 'dark';
	}[] = [
		{
			id: 'system',
			label: 'Système',
			desc: "Suit automatiquement l'apparence de votre appareil.",
			preview: 'system'
		},
		{
			id: 'light',
			label: 'Clair',
			desc: 'Surfaces lumineuses et contraste élevé.',
			preview: 'light'
		},
		{
			id: 'dark',
			label: 'Sombre',
			desc: 'Palette bleu-ardoise reposante pour les yeux.',
			preview: 'dark'
		}
	];

	function selectTheme(next: ThemePreference) {
		if (next === activeTheme) return;
		optTheme = next;
		themeStore.setPreference(next);
		themeFormRef?.requestSubmit();
	}

	// Comportement : double touche pour aimer
	let serverDoubleTap = $derived(user.doubleTap ?? false);
	let optDoubleTap = $state<boolean | null>(null);
	let doubleTap = $derived(optDoubleTap !== null ? optDoubleTap : serverDoubleTap);
	let behaviorFormRef = $state<HTMLFormElement | undefined>();

	function handleBehaviorChange() {
		behaviorFormRef?.requestSubmit();
	}
</script>

<SettingsCard
	title="Apparence & Thème"
	description="Choisissez le thème de l'interface. Votre préférence est enregistrée sur votre compte."
>
	<div class="theme-grid" role="radiogroup" aria-label="Thème de l'application">
		{#each THEME_OPTIONS as option (option.id)}
			<button
				type="button"
				role="radio"
				aria-checked={activeTheme === option.id}
				class={['theme-card', { selected: activeTheme === option.id }]}
				onclick={() => selectTheme(option.id)}
			>
				<span class={['theme-swatch', `swatch-${option.preview}`]} aria-hidden="true">
					<span class="swatch-bar"></span>
					<span class="swatch-line"></span>
				</span>
				<span class="theme-card-label">{option.label}</span>
				<span class="theme-card-desc">{option.desc}</span>
			</button>
		{/each}
	</div>
</SettingsCard>

<SettingsCard
	title="Comportement de l'app"
	description="Ajustez les gestes et interactions rapides."
>
	<SettingsToggle
		title="Activer la double touche pour aimer"
		description="Appuyez deux fois rapidement sur une publication pour l'aimer."
		checked={doubleTap}
		onchange={(e: Event) => {
			optDoubleTap = (e.target as HTMLInputElement).checked;
			handleBehaviorChange();
		}}
	/>
</SettingsCard>

<form
	bind:this={themeFormRef}
	method="POST"
	action="?/updateTheme"
	{@attach enhance(({ formData }) => {
		formData.set('theme', activeTheme);
		return async ({ update }) => {
			await update({ reset: false });
			optTheme = null;
		};
	})}
></form>

<form
	bind:this={behaviorFormRef}
	method="POST"
	action="?/updateBehaviorToggles"
	{@attach enhance(({ formData }) => {
		formData.set('doubleTap', String(doubleTap));
		return async ({ update }) => {
			await update({ reset: false });
			optDoubleTap = null;
		};
	})}
></form>

<style>
	.theme-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-3);
	}

	@media (max-width: 640px) {
		.theme-grid {
			grid-template-columns: 1fr;
		}
	}

	.theme-card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-3);
		border-radius: var(--radius-lg);
		border: 2px solid var(--border-default);
		background: var(--bg-page);
		color: var(--text-primary);
		text-align: left;
		cursor: pointer;
		transition:
			border-color var(--transition-fast),
			background-color var(--transition-fast),
			box-shadow var(--transition-fast);
	}

	.theme-card:hover {
		border-color: var(--border-strong);
		background: var(--bg-subtle);
	}

	.theme-card.selected {
		border-color: var(--accent);
		background: var(--accent-soft);
		box-shadow: var(--shadow-focus);
	}

	.theme-swatch {
		width: 100%;
		height: 44px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		padding: 7px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		overflow: hidden;
	}

	.swatch-bar {
		display: block;
		width: 45%;
		height: 7px;
		border-radius: var(--radius-full);
	}

	.swatch-line {
		display: block;
		width: 75%;
		height: 6px;
		border-radius: var(--radius-full);
		opacity: 0.6;
	}

	.swatch-light {
		background: #ffffff;
	}
	.swatch-light .swatch-bar {
		background: #0273b5;
	}
	.swatch-light .swatch-line {
		background: #94a3b8;
	}

	.swatch-dark {
		background: #0f172a;
		border-color: #334155;
	}
	.swatch-dark .swatch-bar {
		background: #38bdf8;
	}
	.swatch-dark .swatch-line {
		background: #64748b;
	}

	.swatch-system {
		background: linear-gradient(135deg, #ffffff 50%, #0f172a 50%);
	}
	.swatch-system .swatch-bar {
		background: #0273b5;
	}
	.swatch-system .swatch-line {
		background: #64748b;
	}

	.theme-card-label {
		font-size: var(--text-base);
		font-weight: 700;
		color: var(--text-primary);
	}

	.theme-card-desc {
		font-size: var(--text-xs);
		color: var(--text-muted);
		line-height: 1.35;
	}
</style>
