<script lang="ts">
	/**
	 * @component SettingsPersonalization
	 * @domain settings
	 * @description Onglet Personnalisation des paramètres : préférences de comportement (double touche pour aimer),
	 * choix du thème (Système, Clair, Sombre) et couleurs personnalisées (accent et fond) synchronisés en BDD.
	 */

	import { enhance } from '$app/forms';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsToggle from './ui/SettingsToggle.svelte';
	import {
		normalizeThemePreference,
		themeStore,
		type ThemePreference
	} from '#lib/client/stores/theme.svelte.ts';
	import {
		ACCENT_PRESETS,
		BG_PRESETS,
		normalizeThemeColors
	} from '#lib/client/utils/themeColors.ts';
	import type { User } from '#lib/types/index.ts';

	let { user }: { user: User } = $props();

	// Comportement : double touche pour aimer
	let serverDoubleTap = $derived(user.doubleTap ?? false);
	let optDoubleTap = $state<boolean | null>(null);
	let doubleTap = $derived(optDoubleTap !== null ? optDoubleTap : serverDoubleTap);
	let behaviorFormRef = $state<HTMLFormElement | undefined>();

	function handleBehaviorChange() {
		behaviorFormRef?.requestSubmit();
	}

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

	// Couleurs personnalisées (accent + fond, optimistes + synchronisées en BDD)
	let serverColors = $derived(normalizeThemeColors(user.themeColors));
	let optColors = $state<{ accent: string | null; bg: string | null } | null>(null);
	let activeColors = $derived(optColors ?? serverColors);
	let colorsFormRef = $state<HTMLFormElement | undefined>();
	let colorSaveTimer: ReturnType<typeof setTimeout> | null = null;

	let isCustomAccent = $derived(
		activeColors.accent !== null && !ACCENT_PRESETS.some((p) => p.value === activeColors.accent)
	);
	let hasCustomColors = $derived(activeColors.accent !== null || activeColors.bg !== null);

	let accentPickerValue = $derived(
		activeColors.accent ?? (themeStore.resolved === 'dark' ? '#38bdf8' : '#0273b5')
	);

	$effect(() => {
		return () => {
			if (colorSaveTimer) clearTimeout(colorSaveTimer);
		};
	});

	function persistColors(next: { accent: string | null; bg: string | null }, debounced = false) {
		optColors = next;
		themeStore.setColors(next);

		if (colorSaveTimer) {
			clearTimeout(colorSaveTimer);
			colorSaveTimer = null;
		}

		if (debounced) {
			colorSaveTimer = setTimeout(() => {
				colorSaveTimer = null;
				colorsFormRef?.requestSubmit();
			}, 350);
		} else {
			colorsFormRef?.requestSubmit();
		}
	}

	function selectAccent(value: string | null, debounced = false) {
		if (value === activeColors.accent && !colorSaveTimer) return;
		persistColors({ accent: value, bg: activeColors.bg }, debounced);
	}

	function selectBg(value: string | null) {
		if (value === activeColors.bg) return;
		persistColors({ accent: activeColors.accent, bg: value }, false);
	}

	function resetColors() {
		if (!hasCustomColors) return;
		persistColors({ accent: null, bg: null }, false);
	}
</script>

<SettingsCard
	title="Comportement de l'app"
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
	title="Couleurs"
	description="Choisissez une couleur d'accent et une couleur de fond."
>
	<div class="colors-stack">
		<div class="color-group">
			<div class="color-group-header">
				<span class="color-group-title">Couleur d'accent</span>
				<span class="color-group-hint">Boutons, liens et éléments actifs</span>
			</div>
			<div class="swatches-row" role="radiogroup" aria-label="Couleur d'accent">
				{#each ACCENT_PRESETS as preset (preset.id)}
					<button
						type="button"
						role="radio"
						aria-checked={activeColors.accent === preset.value}
						class={['color-chip', { selected: activeColors.accent === preset.value }]}
						onclick={() => selectAccent(preset.value)}
					>
						<span class="color-dot" style="background: {preset.swatch}" aria-hidden="true"></span>
						<span>{preset.label}</span>
					</button>
				{/each}
				<label
					class={['color-chip', 'color-picker-chip', { selected: isCustomAccent }]}
					title="Choisir une couleur d'accent libre"
				>
					<span>{isCustomAccent ? activeColors.accent : 'Libre'}</span>
					<input
						type="color"
						class="sr-color-input"
						aria-label="Couleur d'accent personnalisée"
						value={accentPickerValue}
						oninput={(e) => selectAccent((e.currentTarget as HTMLInputElement).value, true)}
						onchange={(e) => selectAccent((e.currentTarget as HTMLInputElement).value, false)}
					/>
				</label>
			</div>
		</div>

		<div class="color-group">
			<div class="color-group-header">
				<span class="color-group-title">Couleur de fond</span>
				<span class="color-group-hint">Teinte générale des pages et des cartes</span>
			</div>
			<div class="swatches-row" role="radiogroup" aria-label="Couleur de fond">
				{#each BG_PRESETS as preset (preset.id)}
					<button
						type="button"
						role="radio"
						aria-checked={activeColors.bg === preset.value}
						class={['color-chip', { selected: activeColors.bg === preset.value }]}
						onclick={() => selectBg(preset.value)}
					>
						<span
							class="color-dot"
							style="background: {themeStore.resolved === 'dark' ? preset.dark : preset.light}"
							aria-hidden="true"
						></span>
						<span>{preset.label}</span>
					</button>
				{/each}
			</div>
		</div>

		<div class="colors-footer">
			<button
				type="button"
				class="btn-secondary reset-colors-btn"
				disabled={!hasCustomColors}
				onclick={resetColors}
			>
				Réinitialiser les couleurs
			</button>
		</div>
	</div>
</SettingsCard>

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
	bind:this={colorsFormRef}
	method="POST"
	action="?/updateThemeColors"
	{@attach enhance(({ formData }) => {
		formData.set('accent', activeColors.accent ?? '');
		formData.set('bg', activeColors.bg ?? '');
		return async ({ update }) => {
			await update({ reset: false });
			optColors = null;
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

	/* Couleurs personnalisées */
	.colors-stack {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.color-group {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.color-group-header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.color-group-title {
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--text-primary);
	}

	.color-group-hint {
		font-size: var(--text-xs);
		color: var(--text-muted);
	}

	.swatches-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.color-chip {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		padding: 0.45rem 0.75rem;
		border-radius: var(--radius-full);
		border: 1.5px solid var(--border-default);
		background: var(--bg-page);
		color: var(--text-primary);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		transition:
			border-color var(--transition-fast),
			background-color var(--transition-fast),
			box-shadow var(--transition-fast);
	}

	.color-chip:hover {
		border-color: var(--border-strong);
		background: var(--bg-subtle);
	}

	.color-chip.selected {
		border-color: var(--accent);
		background: var(--accent-soft);
		box-shadow: var(--shadow-focus);
	}

	.color-dot {
		width: 16px;
		height: 16px;
		border-radius: var(--radius-full);
		border: 1px solid rgba(128, 128, 128, 0.35);
		flex-shrink: 0;
	}

	.color-picker-chip {
		overflow: hidden;
	}

	.sr-color-input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}

	.colors-footer {
		display: flex;
		justify-content: flex-end;
		padding-top: var(--space-2);
		border-top: 1px solid var(--border-subtle);
	}

	.reset-colors-btn {
		font-size: var(--text-sm);
		padding: 0.45rem 0.9rem;
	}
</style>
