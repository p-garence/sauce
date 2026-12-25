<!--
  @component AdminIconsManager
  @domain Admin / Appearance
  @description Gestion des packs d'icônes intégrés de l'instance (Lucide et Original)
  @responsibilities
    - Autoriser ou désactiver les styles d'icônes intégrés (Lucide, Original)
    - Définir le pack intégré par défaut appliqué aux membres sans pack personnalisé actif
    - Enregistrer la configuration vers `/api/admin/appearance/icons`
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { InstanceSettingsData } from '#lib/types/index.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Configuration actuelle des paramètres de l'instance */
		instanceSettings: InstanceSettingsData;
	}

	let { instanceSettings }: Props = $props();

	let allowedBuiltin = $state<string[]>(
		untrack(() => [...(instanceSettings.allowedBuiltinIconPacks || ['lucide', 'original'])])
	);
	let selectedDefaultKey = $state<string>(
		untrack(() => (instanceSettings.defaultIconPack === 'original' ? 'original' : 'lucide'))
	);
	let isSavingIcons = $state(false);
	let iconSaveMessage = $state<string | null>(null);
	let iconSaveError = $state<string | null>(null);

	function toggleBuiltin(pack: 'lucide' | 'original', checked: boolean) {
		if (checked) {
			if (!allowedBuiltin.includes(pack)) {
				allowedBuiltin = [...allowedBuiltin, pack];
			}
		} else {
			if (allowedBuiltin.length <= 1) {
				alert(t('admin.appearance.builtinMinOneAlert'));
				return;
			}
			allowedBuiltin = allowedBuiltin.filter((p) => p !== pack);
			if (selectedDefaultKey === pack) {
				selectedDefaultKey = allowedBuiltin[0] || 'lucide';
			}
		}
	}

	async function handleSaveIconSettings() {
		isSavingIcons = true;
		iconSaveMessage = null;
		iconSaveError = null;

		try {
			const res = await fetch('/api/admin/appearance/icons', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					allowedBuiltinIconPacks: allowedBuiltin,
					defaultIconPack: selectedDefaultKey
				})
			});

			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.error || t('admin.appearance.builtinSaveError'));
			}

			iconSaveMessage = t('admin.appearance.builtinSaveSuccess');
		} catch (err: unknown) {
			iconSaveError =
				err instanceof Error ? err.message : t('admin.appearance.builtinUnknownError');
		} finally {
			isSavingIcons = false;
		}
	}
</script>

<section class="card-section">
	<div class="section-header">
		<div>
			<h2 class="section-title">{t('admin.appearance.builtinTitle')}</h2>
			<p class="section-subtitle">
				{t('admin.appearance.builtinSubtitle')}
			</p>
		</div>
	</div>

	{#if iconSaveMessage}
		<p class="status-banner success" role="status">{iconSaveMessage}</p>
	{/if}
	{#if iconSaveError}
		<p class="status-banner error" role="alert">{iconSaveError}</p>
	{/if}

	<div class="builtin-list">
		<label class="builtin-row">
			<input
				type="checkbox"
				checked={allowedBuiltin.includes('lucide')}
				onchange={(e) => toggleBuiltin('lucide', e.currentTarget.checked)}
			/>
			<span><strong>Lucide</strong> — {t('admin.appearance.lucideDesc')}</span>
		</label>
		<label class="builtin-row">
			<input
				type="checkbox"
				checked={allowedBuiltin.includes('original')}
				onchange={(e) => toggleBuiltin('original', e.currentTarget.checked)}
			/>
			<span><strong>Original</strong> — {t('admin.appearance.originalDesc')}</span>
		</label>
	</div>

	<div class="default-select-row">
		<label for="default-builtin-icon-pack">{t('admin.appearance.defaultBuiltinLabel')}</label>
		<select id="default-builtin-icon-pack" bind:value={selectedDefaultKey}>
			{#each allowedBuiltin as key (key)}
				<option value={key}>{key === 'lucide' ? 'Lucide' : 'Original'}</option>
			{/each}
		</select>
	</div>

	<div class="actions-row">
		<button
			type="button"
			class="btn-save"
			disabled={isSavingIcons}
			onclick={handleSaveIconSettings}
		>
			{isSavingIcons ? t('admin.appearance.saving') : t('admin.appearance.saveButton')}
		</button>
	</div>
</section>

<style>
	.card-section {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.section-title {
		margin: 0 0 6px 0;
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.section-subtitle {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.status-banner {
		margin: 0;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
	}

	.status-banner.success {
		background: var(--bg-surface-hover);
		border: 1px solid var(--border-strong);
		color: var(--text-primary);
	}

	.status-banner.error {
		background: var(--danger-bg, rgba(220, 38, 38, 0.08));
		border: 1px solid var(--danger-border, rgba(220, 38, 38, 0.3));
		color: var(--danger-text);
	}

	.builtin-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.builtin-row {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 0.9rem;
		color: var(--text-primary);
		cursor: pointer;
	}

	.default-select-row {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}

	.default-select-row label {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.default-select-row select {
		padding: 7px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-base);
		color: var(--text-primary);
		font-size: 0.88rem;
	}

	.actions-row {
		display: flex;
		justify-content: flex-end;
	}

	.btn-save {
		padding: 8px 16px;
		border-radius: var(--radius-md);
		border: none;
		background: var(--accent);
		color: var(--text-on-accent);
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-save:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
