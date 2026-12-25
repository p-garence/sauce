<!--
  @component OpenOnMyInstanceBar
  @domain post
  @description Barre d'action proposée aux visiteurs non connectés sur une publication publique
  pour l'ouvrir directement au sein de leur propre instance Sauce (« Voir sur mon instance »).
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Identifiant UUID local de la publication publique (si barre sur un post) */
		postId?: string;
		/** Nom d'utilisateur local du profil (si barre sur une page profil) */
		profileUsername?: string;
		/** Style d'intégration ('post' en pied de carte, 'profile' sous l'en-tête profil) */
		variant?: 'post' | 'profile';
	}

	let { postId = '', profileUsername = '', variant = 'post' }: Props = $props();
	let inputDomId = $derived(
		postId ? `remote-instance-${postId}` : `remote-instance-profile-${profileUsername}`
	);

	const STORAGE_KEY = 'sauce_home_instance';

	let savedOrigin = $state<string | null>(null);
	let savedHost = $derived.by(() => {
		if (!savedOrigin) return null;
		try {
			return new URL(savedOrigin).host;
		} catch {
			return null;
		}
	});

	let isEditing = $state(false);
	let instanceInput = $state('');
	let errorMsg = $state('');

	onMount(() => {
		try {
			const stored = localStorage.getItem(STORAGE_KEY)?.trim() || '';
			if (stored) {
				const parsed = normalizeInstanceOrigin(stored);
				if (parsed && parsed.host !== window.location.host) {
					savedOrigin = parsed.origin;
					instanceInput = parsed.host;
				}
			}
		} catch {
			// Navigation privée / stockage désactivé
		}
	});

	function normalizeInstanceOrigin(raw: string): { origin: string; host: string } | null {
		let value = raw.trim();
		if (!value) return null;

		// Si l'utilisateur saisit son handle complet (@alice@domaine.tld), extraire le domaine
		const withoutLeadingAt = value.replace(/^@+/, '');
		if (withoutLeadingAt.includes('@') && !withoutLeadingAt.includes('://')) {
			value = withoutLeadingAt.slice(withoutLeadingAt.lastIndexOf('@') + 1).trim();
		}

		if (!/^https?:\/\//i.test(value)) {
			const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value);
			value = `${isLocal ? 'http' : 'https'}://${value}`;
		}

		try {
			const parsed = new URL(value);
			if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
			const hostOnly = parsed.hostname.toLowerCase();
			if (!hostOnly.includes('.') && hostOnly !== 'localhost' && hostOnly !== '127.0.0.1') {
				return null;
			}
			return {
				origin: `${parsed.protocol}//${parsed.host}`,
				host: parsed.host.toLowerCase()
			};
		} catch {
			return null;
		}
	}

	function redirectToInstance(origin: string) {
		const currentDomain = window.location.host;
		const targetUrl = profileUsername
			? `${origin}/profil/${encodeURIComponent(`${profileUsername}@${currentDomain}`)}`
			: `${origin}/post/remote?domain=${encodeURIComponent(currentDomain)}&id=${encodeURIComponent(postId)}`;
		window.location.href = targetUrl;
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';

		const parsed = normalizeInstanceOrigin(instanceInput);
		if (!parsed) {
			errorMsg = t('feed.remoteBar.invalidDomain');
			return;
		}

		if (typeof window !== 'undefined' && parsed.host === window.location.host.toLowerCase()) {
			errorMsg = t('feed.remoteBar.alreadyOnInstance');
			return;
		}

		try {
			localStorage.setItem(STORAGE_KEY, parsed.origin);
		} catch {
			// Ignorer si localStorage indisponible
		}

		savedOrigin = parsed.origin;
		isEditing = false;
		redirectToInstance(parsed.origin);
	}
</script>

<div class={['open-remote-bar', { 'profile-variant': variant === 'profile' }]}>
	{#if savedOrigin && savedHost && !isEditing}
		<div class="saved-row">
			<button
				type="button"
				class="btn-open-instance"
				onclick={() => savedOrigin && redirectToInstance(savedOrigin)}
			>
				<Icon name="action.copy_link" size={15} />
				<span>{t('feed.remoteBar.viewOnHostPrefix')} <strong>{savedHost}</strong></span>
			</button>
			<button
				type="button"
				class="btn-change-instance"
				onclick={() => {
					instanceInput = savedHost || '';
					errorMsg = '';
					isEditing = true;
				}}
			>
				{t('feed.remoteBar.changeInstance')}
			</button>
		</div>
	{:else if isEditing}
		<form class="instance-form" onsubmit={handleSubmit}>
			<label for={inputDomId} class="sr-only">{t('feed.remoteBar.instanceLabel')}</label>
			<input
				id={inputDomId}
				type="text"
				inputmode="url"
				autocomplete="url"
				placeholder={t('feed.remoteBar.instancePlaceholder')}
				bind:value={instanceInput}
				class="instance-input"
			/>
			<div class="form-actions">
				<button type="submit" class="btn-confirm">{t('feed.remoteBar.open')}</button>
				<button
					type="button"
					class="btn-cancel"
					onclick={() => {
						isEditing = false;
						errorMsg = '';
					}}
				>
					{t('common.actions.cancel')}
				</button>
			</div>
		</form>
		{#if errorMsg}
			<p class="instance-error" role="alert">{errorMsg}</p>
		{/if}
	{:else}
		<button
			type="button"
			class="btn-trigger-instance"
			onclick={() => {
				errorMsg = '';
				isEditing = true;
			}}
		>
			<Icon name="action.copy_link" size={15} />
			<span>{t('feed.remoteBar.viewOnMyInstance')}</span>
		</button>
	{/if}
</div>

<style>
	.open-remote-bar {
		padding: 10px 16px 12px;
		border-top: 1px solid var(--border-subtle);
		background: var(--bg-page);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.open-remote-bar.profile-variant {
		margin-top: 12px;
		padding: 10px 12px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
	}

	.saved-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}

	.btn-trigger-instance,
	.btn-open-instance {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		align-self: flex-start;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-primary);
		font-size: 0.85rem;
		font-weight: 500;
		padding: 6px 12px;
		border-radius: var(--radius-full);
		cursor: pointer;
		transition:
			background-color 0.15s,
			border-color 0.15s;
	}

	.btn-trigger-instance:hover,
	.btn-open-instance:hover {
		background: var(--bg-subtle);
		border-color: var(--border-strong);
	}

	.btn-change-instance {
		background: none;
		border: none;
		color: var(--text-muted);
		font-size: 0.8rem;
		text-decoration: underline;
		cursor: pointer;
		padding: 4px 6px;
	}

	.btn-change-instance:hover {
		color: var(--text-primary);
	}

	.instance-form {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.instance-input {
		flex: 1;
		min-width: 190px;
		padding: 7px 11px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.instance-input:focus {
		outline: 2px solid var(--bg-inverted);
		outline-offset: 1px;
		border-color: transparent;
	}

	.form-actions {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.btn-confirm {
		background: var(--bg-inverted);
		color: var(--text-on-inverted);
		border: none;
		border-radius: var(--radius-md);
		padding: 7px 13px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-confirm:hover {
		background: #1e293b;
	}

	.btn-cancel {
		background: transparent;
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		padding: 7px 11px;
		font-size: 0.85rem;
		cursor: pointer;
	}

	.instance-error {
		margin: 0;
		font-size: 0.8rem;
		color: var(--danger-hover);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
