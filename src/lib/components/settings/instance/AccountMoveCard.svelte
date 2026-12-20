<!--
  @component AccountMoveCard
  @domain settings/instance
  @description Interface guidée pour la redirection fédérée des abonnés (`AccountMoved`) avec double preuve cryptographique et avertissements sur les instances bannies.
  @responsibilities
    - Générer un jeton signé (`MoveTargetToken`) sur la nouvelle instance pour autoriser la migration depuis un ancien compte
    - Pré-vérifier la compatibilité et le nombre d'abonnés transférables / exclus (instances bannies)
    - Exécuter ou annuler la redirection fédérée après confirmation par mot de passe
-->
<script lang="ts">
	import SettingsCard from '$lib/components/settings/ui/SettingsCard.svelte';
	import type { AccountMovePreview } from '$lib/types';

	interface Props {
		/** Indique si la fédération est activée sur cette instance */
		federationEnabled: boolean;
		/** Handle cible si ce compte a déjà migré */
		movedToHandle?: string | null;
		/** Ancien handle déjà autorisé sur ce compte (nouvelle instance) */
		authorizedMoveFromHandle?: string | null;
	}

	let {
		federationEnabled,
		movedToHandle = null,
		authorizedMoveFromHandle = null
	}: Props = $props();

	let activeMovedTo = $state<string | null>(null);
	let currentMovedTo = $derived(activeMovedTo ?? movedToHandle);

	// Étape A : Je reçois mes abonnés sur cette nouvelle instance
	let fromHandleInput = $state('');
	let generatedToken = $state('');
	let tokenError = $state('');
	let isGeneratingToken = $state(false);
	let copiedToken = $state(false);

	// Étape B : Je quitte cette instance et je redirige mes abonnés
	let targetHandleInput = $state('');
	let moveTokenInput = $state('');
	let passwordInput = $state('');
	let preview = $state<AccountMovePreview | null>(null);
	let isPreviewing = $state(false);
	let isExecuting = $state(false);
	let isCancelling = $state(false);
	let moveError = $state('');
	let moveSuccess = $state('');

	async function handleGenerateToken() {
		isGeneratingToken = true;
		tokenError = '';
		generatedToken = '';
		copiedToken = false;
		try {
			const res = await fetch('/api/account/move/token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ fromHandle: fromHandleInput })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Erreur génération jeton.');
			generatedToken = data.token;
		} catch (err) {
			tokenError = err instanceof Error ? err.message : 'Erreur.';
		} finally {
			isGeneratingToken = false;
		}
	}

	async function copyToken() {
		if (!generatedToken) return;
		await navigator.clipboard.writeText(generatedToken);
		copiedToken = true;
	}

	async function handlePreview() {
		isPreviewing = true;
		moveError = '';
		preview = null;
		try {
			const res = await fetch('/api/account/move/preview', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ targetHandle: targetHandleInput })
			});
			const data = (await res.json()) as { preview?: AccountMovePreview; error?: string };
			if (!res.ok || !data.preview) throw new Error(data.error || 'Erreur pré-vérification.');
			preview = data.preview;
		} catch (err) {
			moveError = err instanceof Error ? err.message : 'Erreur.';
		} finally {
			isPreviewing = false;
		}
	}

	async function handleExecuteMove() {
		isExecuting = true;
		moveError = '';
		moveSuccess = '';
		try {
			const res = await fetch('/api/account/move/execute', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targetHandle: targetHandleInput,
					moveToken: moveTokenInput,
					password: passwordInput
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Erreur lors de la migration.');
			activeMovedTo = data.movedToHandle;
			passwordInput = '';
			moveSuccess = `Migration déclenchée vers @${data.movedToHandle} (${data.localFollowersTransferred} abonné(s) locaux transférés, ${data.notifiedRemoteDomains} instance(s) notifiée(s)).`;
		} catch (err) {
			moveError = err instanceof Error ? err.message : 'Erreur lors de la migration.';
		} finally {
			isExecuting = false;
		}
	}

	async function handleCancelMove() {
		if (!confirm('Annuler la redirection de votre compte ?')) return;
		isCancelling = true;
		moveError = '';
		try {
			const res = await fetch('/api/account/move/cancel', { method: 'POST' });
			if (!res.ok) throw new Error("Impossible d'annuler la redirection.");
			activeMovedTo = '';
			moveSuccess = 'Redirection annulée.';
		} catch (err) {
			moveError = err instanceof Error ? err.message : 'Erreur.';
		} finally {
			isCancelling = false;
		}
	}
</script>

<SettingsCard title="Transfert automatique des abonnés (Fédération)">
	{#if !federationEnabled}
		<p class="card-hint">
			La fédération est désactivée sur cette instance : le transfert automatique en direct des
			abonnés n'est pas disponible. Utilisez l'archive portable (.tar.gz) ci-dessus pour déplacer
			toutes vos données.
		</p>
	{:else if currentMovedTo}
		<div class="moved-banner">
			<p>
				Ce compte est actuellement redirigé vers <strong>@{currentMovedTo}</strong>.
			</p>
			<button
				type="button"
				class="btn-secondary"
				disabled={isCancelling}
				onclick={handleCancelMove}
			>
				{isCancelling ? 'Annulation...' : 'Annuler la redirection'}
			</button>
		</div>
	{:else}
		<p class="card-hint">
			Pour transférer automatiquement vos abonnés en toute sécurité, autorisez d'abord la migration
			depuis votre <strong>nouveau compte</strong> pour obtenir un jeton signé, puis validez depuis
			votre <strong>ancien compte</strong>.
		</p>

		<div class="move-block">
			<h4 class="sub-title">1. J'arrive ici (générer un jeton d'autorisation)</h4>
			{#if authorizedMoveFromHandle}
				<p class="small-note">
					Ancien compte actuellement autorisé : <strong>@{authorizedMoveFromHandle}</strong>
				</p>
			{/if}
			<div class="inline-row">
				<input
					type="text"
					class="text-input"
					placeholder="ancien_pseudo@ancienne-instance.tld"
					bind:value={fromHandleInput}
				/>
				<button
					type="button"
					class="btn-secondary"
					disabled={!fromHandleInput.trim() || isGeneratingToken}
					onclick={handleGenerateToken}
				>
					{isGeneratingToken ? 'Génération...' : 'Générer le jeton'}
				</button>
			</div>
			{#if tokenError}
				<p class="msg-error" role="alert">{tokenError}</p>
			{/if}
			{#if generatedToken}
				<div class="token-box">
					<code class="token-code">{generatedToken}</code>
					<button type="button" class="btn-secondary" onclick={copyToken}>
						{copiedToken ? 'Copié' : 'Copier le jeton'}
					</button>
				</div>
			{/if}
		</div>

		<hr class="divider" />

		<div class="move-block">
			<h4 class="sub-title">2. Je quitte cette instance (transférer mes abonnés)</h4>
			<div class="inline-row">
				<input
					type="text"
					class="text-input"
					placeholder="nouveau_pseudo@nouvelle-instance.tld"
					bind:value={targetHandleInput}
				/>
				<button
					type="button"
					class="btn-secondary"
					disabled={!targetHandleInput.trim() || isPreviewing}
					onclick={handlePreview}
				>
					{isPreviewing ? 'Vérification...' : 'Vérifier'}
				</button>
			</div>

			{#if preview}
				<div class="preview-box" class:preview-warn={!preview.canMoveFederated}>
					{#if !preview.canMoveFederated}
						<strong>Transfert automatique indisponible</strong>
						<p>{preview.reasonMessage}</p>
					{:else}
						<strong>Prêt pour la migration vers @{preview.targetHandle}</strong>
						<p>
							{preview.totalTransferableFollowersCount} abonné(s) seront transférés automatiquement ({preview.localFollowersCount}
							locaux, {preview.remoteTransferableFollowersCount}
							distants).
						</p>
						{#if preview.excludedBannedFollowersCount > 0}
							<p class="msg-error">
								Attention : {preview.excludedBannedFollowersCount} abonné(s) sur des instances bannies
								({preview.excludedBannedDomains.join(', ')}) ne vous suivront pas.
							</p>
						{/if}
					{/if}
				</div>
			{/if}

			<textarea
				class="text-input"
				rows="2"
				placeholder="Collez ici le jeton de migration généré sur votre nouvelle instance"
				bind:value={moveTokenInput}></textarea>

			<input
				type="password"
				class="text-input"
				placeholder="Confirmez votre mot de passe actuel"
				bind:value={passwordInput}
			/>

			<button
				type="button"
				class="btn-primary"
				disabled={!targetHandleInput.trim() ||
					!moveTokenInput.trim() ||
					!passwordInput.trim() ||
					isExecuting}
				onclick={handleExecuteMove}
			>
				{isExecuting ? 'Migration en cours...' : 'Transférer mes abonnés maintenant'}
			</button>

			{#if moveError}
				<p class="msg-error" role="alert">{moveError}</p>
			{/if}
			{#if moveSuccess}
				<p class="msg-success" role="status">{moveSuccess}</p>
			{/if}
		</div>
	{/if}
</SettingsCard>

<style>
	.card-hint,
	.small-note {
		margin: 0 0 12px;
		font-size: 0.85rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.move-block {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.sub-title {
		margin: 0;
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.inline-row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.text-input {
		flex: 1;
		min-width: 220px;
		padding: 9px 12px;
		border-radius: 8px;
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-primary);
		font-size: 0.88rem;
		box-sizing: border-box;
	}

	.token-box {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border-radius: 8px;
		background: var(--bg-page);
		border: 1px solid var(--border-strong);
	}

	.token-code {
		font-size: 0.75rem;
		word-break: break-all;
		color: var(--text-primary);
	}

	.preview-box,
	.moved-banner {
		padding: 12px 14px;
		border-radius: 8px;
		background: var(--bg-page);
		border: 1px solid var(--border-strong);
		font-size: 0.84rem;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.preview-box p,
	.moved-banner p {
		margin: 0;
	}

	.preview-box.preview-warn {
		border-color: var(--danger-border, rgba(220, 38, 38, 0.4));
	}

	.divider {
		border: none;
		border-top: 1px solid var(--border-default);
		margin: 16px 0;
	}

	.btn-primary,
	.btn-secondary {
		padding: 8px 14px;
		border-radius: 8px;
		font-size: 0.86rem;
		font-weight: 600;
		cursor: pointer;
		align-self: flex-start;
	}

	.btn-primary {
		background: var(--accent);
		color: #ffffff;
		border: none;
	}

	.btn-secondary {
		background: var(--bg-page);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
	}

	button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.msg-error {
		margin: 0;
		font-size: 0.84rem;
		color: var(--danger-text);
	}

	.msg-success {
		margin: 0;
		font-size: 0.84rem;
		color: var(--accent-hover, var(--accent));
		font-weight: 600;
	}
</style>
