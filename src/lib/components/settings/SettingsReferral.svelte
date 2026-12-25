<!--
  @component SettingsReferral
  @domain settings/referral
  @description Panneau de gestion des clés de parrainage / invitation de l'utilisateur.
  @responsibilities
    - Afficher le quota et l'état des clés d'invitation (actives ou déjà utilisées)
    - Permettre la copie rapide au clic de n'importe quelle clé dans le presse-papier avec feedback visuel
    - Générer de nouvelles clés via l'action serveur SvelteKit ?/generateKey
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsButton from '#lib/components/settings/ui/SettingsButton.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { InviteKey, FormResult } from '#lib/types/index.ts';

	let {
		keys,
		form,
		maxInvites = 10
	}: {
		keys: InviteKey[];
		form?: FormResult;
		maxInvites?: number;
	} = $props();

	let loading = $state(false);
	let copiedKeyId = $state<string | null>(null);

	async function copyKey(keyText: string, keyId: string) {
		try {
			await navigator.clipboard.writeText(keyText);
			copiedKeyId = keyId;
			setTimeout(() => {
				if (copiedKeyId === keyId) {
					copiedKeyId = null;
				}
			}, 2000);
		} catch (err) {
			console.error('Erreur lors de la copie de la clé:', err);
		}
	}
</script>

<SettingsCard
	title={t('settings.referral.cardTitle')}
	description={t('settings.referral.cardDesc', { max: maxInvites })}
>
	<div class="keys-stats">
		<span>
			<strong>{keys.length}</strong>
			{t('settings.referral.keysGeneratedSuffix', { max: maxInvites })}
		</span>
	</div>

	{#if form?.message && !form?.success}
		<div class="error-box">{form.message}</div>
	{/if}

	<!-- On conserve le formulaire natif SvelteKit, c'est ce qui est le plus robuste -->
	<form
		method="POST"
		action="?/generateKey"
		{@attach enhance(() => {
			loading = true;
			return async ({ update }) => {
				await update();
				loading = false;
			};
		})}
	>
		<div class="button-wrapper">
			<SettingsButton type="submit" disabled={loading || keys.length >= maxInvites}>
				{loading ? t('settings.referral.generating') : t('settings.referral.generateButton')}
			</SettingsButton>
		</div>
	</form>

	<ul class="keys-list">
		{#each keys as k (k.id)}
			<li class="key-item">
				<button
					type="button"
					class="key-code-btn"
					onclick={() => copyKey(k.key, k.id)}
					title={t('settings.referral.copyKeyTitle')}
					aria-label={t('settings.referral.copyKeyAria', { key: k.key })}
				>
					<span class="key-code">{k.key}</span>
					<span class={['copy-badge', { copied: copiedKeyId === k.id }]}>
						{#if copiedKeyId === k.id}
							<svg
								viewBox="0 0 24 24"
								width="14"
								height="14"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<polyline points="20 6 9 17 4 12"></polyline>
							</svg>
							<span>{t('settings.referral.copied')}</span>
						{:else}
							<svg
								viewBox="0 0 24 24"
								width="14"
								height="14"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
								<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
							</svg>
							<span>{t('settings.referral.copy')}</span>
						{/if}
					</span>
				</button>

				{#if k.usedBy}
					<span class="status used">{t('settings.referral.statusUsed')}</span>
				{:else}
					<span class="status active">{t('settings.referral.statusPending')}</span>
				{/if}
			</li>
		{/each}
		{#if keys.length === 0}
			<p class="empty">{t('settings.referral.empty')}</p>
		{/if}
	</ul>
</SettingsCard>

<style>
	.keys-stats {
		margin-bottom: 16px;
		font-size: 0.9rem;
		color: var(--text-primary);
	}
	.error-box {
		background: var(--danger-soft);
		color: var(--danger-hover);
		padding: 12px;
		border-radius: var(--radius-sm);
		margin-bottom: 16px;
		font-size: 0.9rem;
	}
	.button-wrapper {
		margin-bottom: 24px;
	}

	.keys-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.key-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 10px 12px;
		background: var(--bg-page);
		border-radius: var(--radius-md);
		border: 1px dashed var(--border-strong);
		transition:
			background-color 0.15s ease,
			border-color 0.15s ease;
	}
	.key-item:hover {
		background: var(--bg-subtle);
		border-color: var(--border-strong);
	}

	.key-code-btn {
		display: flex;
		align-items: center;
		gap: 12px;
		background: none;
		border: none;
		padding: 4px 6px;
		margin: -4px -6px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: inherit;
		text-align: left;
		transition: background-color 0.15s ease;
	}
	.key-code-btn:hover .key-code {
		color: var(--accent-hover);
	}
	.key-code-btn:focus-visible {
		outline: 2px solid var(--accent-hover);
		outline-offset: 2px;
	}

	.key-code {
		font-family: monospace;
		font-size: 1.1rem;
		font-weight: bold;
		letter-spacing: 1px;
		color: var(--text-primary);
		transition: color 0.15s ease;
	}

	.copy-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 0.75rem;
		font-weight: 600;
		padding: 3px 8px;
		border-radius: var(--radius-sm);
		background: var(--bg-hover);
		color: var(--text-secondary);
		transition: all 0.2s ease;
	}
	.key-code-btn:hover .copy-badge:not(.copied) {
		background: var(--border-strong);
		color: var(--text-heading);
	}
	.copy-badge.copied {
		background: var(--success-soft);
		color: var(--success-text);
	}

	.status {
		font-size: 0.8rem;
		font-weight: bold;
		padding: 4px 8px;
		border-radius: 20px;
		flex-shrink: 0;
	}
	.status.active {
		background: var(--success-soft);
		color: var(--success-text);
	}
	.status.used {
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.empty {
		color: var(--text-muted);
		font-style: italic;
		text-align: center;
		margin-top: 16px;
		font-size: 0.9rem;
	}
</style>
