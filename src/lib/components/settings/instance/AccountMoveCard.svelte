<!--
  @component AccountMoveCard
  @domain settings/instance
  @description Interface de migration de compte : migration complète en 1 clic via clé d'invitation (avec pré-vérification du quota disque) et accordéon pour migrer vers un compte déjà existant.
  @responsibilities
    - Pré-vérifier la compatibilité (clé d'invitation, pseudo, e-mail, quota disque) auprès de l'instance cible
    - Exécuter la migration complète (export archive, création + import sur la cible, transfert des abonnés)
    - Fournir un accordéon repliable pour générer un jeton ou migrer vers un compte déjà créé sur l'instance cible
    - Afficher le bandeau de redirection active et permettre son annulation
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';

	interface Props {
		/** Indique si la fédération est activée sur cette instance */
		federationEnabled: boolean;
		/** Handle cible si ce compte a déjà migré */
		movedToHandle?: string | null;
		/** Ancien handle déjà autorisé sur ce compte (nouvelle instance) */
		authorizedMoveFromHandle?: string | null;
	}

	interface InvitePreflight {
		ok: boolean;
		targetDomain: string;
		inviteValid: boolean;
		usernameAvailable: boolean;
		emailAvailable: boolean;
		requiredBytes: number;
		defaultStorageQuotaBytes: number;
		quotaSufficient: boolean;
		instanceQuotaSufficient: boolean;
		reason: string | null;
	}

	let {
		federationEnabled,
		movedToHandle = null,
		authorizedMoveFromHandle = null
	}: Props = $props();

	let activeMovedTo = $state<string | null>(null);
	let currentMovedTo = $derived(activeMovedTo ?? movedToHandle);

	// Flux principal : migration en 1 clic avec clé d'invitation
	let inviteTargetDomain = $state('');
	let inviteCode = $state('');
	let newUsername = $state('');
	let newEmail = $state('');
	let newPassword = $state('');
	let currentPassword = $state('');

	let preflight = $state<InvitePreflight | null>(null);
	let isCheckingInvite = $state(false);
	let isMigratingInvite = $state(false);
	let inviteError = $state('');
	let inviteSuccess = $state('');
	let inviteTargetLoginUrl = $state('');

	let cleanInviteDomain = $derived(
		inviteTargetDomain
			.trim()
			.replace(/^https?:\/\//i, '')
			.replace(/\/.*$/, '')
	);

	// Flux secondaire (accordéon) : j'ai déjà un compte sur l'instance cible
	let generatedToken = $state('');
	let tokenError = $state('');
	let isGeneratingToken = $state(false);
	let copiedToken = $state(false);

	let existingTargetDomain = $state('');
	let moveTokenInput = $state('');
	let existingPasswordInput = $state('');
	let isExecuting = $state(false);
	let isCancelling = $state(false);
	let moveError = $state('');
	let moveSuccess = $state('');

	let cleanExistingDomain = $derived(
		existingTargetDomain
			.trim()
			.replace(/^https?:\/\//i, '')
			.replace(/\/.*$/, '')
	);

	function formatSize(bytes: number): string {
		if (!bytes || bytes <= 0) return '0 Mo';
		const mb = bytes / (1024 * 1024);
		if (mb >= 1024) return `${(mb / 1024).toFixed(2)} Go`;
		return `${mb.toFixed(1)} Mo`;
	}

	async function handleCheckInvite() {
		isCheckingInvite = true;
		inviteError = '';
		inviteSuccess = '';
		preflight = null;
		try {
			const res = await fetch('/api/account/move/check-invite', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targetDomain: inviteTargetDomain,
					inviteCode,
					username: newUsername,
					email: newEmail
				})
			});
			const data = (await res.json()) as { preflight?: InvitePreflight; error?: string };
			if (!res.ok || !data.preflight) {
				throw new Error(data.error || 'Impossible de vérifier la compatibilité.');
			}
			preflight = data.preflight;
		} catch (err) {
			inviteError = err instanceof Error ? err.message : 'Erreur lors de la vérification.';
		} finally {
			isCheckingInvite = false;
		}
	}

	async function handleMigrateWithInvite() {
		isMigratingInvite = true;
		inviteError = '';
		inviteSuccess = '';
		inviteTargetLoginUrl = '';
		try {
			const res = await fetch('/api/account/move/migrate-with-invite', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targetDomain: inviteTargetDomain,
					inviteCode,
					newUsername,
					newEmail,
					newPassword,
					currentPassword
				})
			});
			const data = (await res.json()) as {
				targetHandle?: string;
				targetUrl?: string;
				importReport?: {
					importedPosts?: number;
					importedStories?: number;
					restoredFollows?: number;
				};
				moveReport?: {
					localFollowersTransferred?: number;
					notifiedRemoteDomains?: number;
				};
				error?: string;
			};
			if (!res.ok || !data.targetHandle) {
				throw new Error(data.error || 'Erreur lors de la migration du compte.');
			}
			activeMovedTo = data.targetHandle;
			newPassword = '';
			currentPassword = '';
			inviteTargetLoginUrl = data.targetUrl || '';
			const postsCount = data.importReport?.importedPosts ?? 0;
			const localFollowers = data.moveReport?.localFollowersTransferred ?? 0;
			const remoteDomains = data.moveReport?.notifiedRemoteDomains ?? 0;
			inviteSuccess = `Migration terminée vers @${data.targetHandle} (${postsCount} publication(s) importée(s), ${localFollowers} abonné(s) locaux transférés, ${remoteDomains} instance(s) notifiée(s)).`;
		} catch (err) {
			inviteError = err instanceof Error ? err.message : 'Erreur lors de la migration.';
		} finally {
			isMigratingInvite = false;
		}
	}

	async function handleGenerateToken() {
		isGeneratingToken = true;
		tokenError = '';
		generatedToken = '';
		copiedToken = false;
		try {
			const res = await fetch('/api/account/move/token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({})
			});
			const data = (await res.json()) as { token?: string; error?: string };
			if (!res.ok || !data.token) throw new Error(data.error || 'Erreur génération jeton.');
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

	async function handleExecuteExistingMove() {
		isExecuting = true;
		moveError = '';
		moveSuccess = '';
		try {
			const res = await fetch('/api/account/move/execute', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targetDomain: existingTargetDomain,
					moveToken: moveTokenInput,
					password: existingPasswordInput
				})
			});
			const data = (await res.json()) as {
				movedToHandle?: string;
				localFollowersTransferred?: number;
				notifiedRemoteDomains?: number;
				error?: string;
			};
			if (!res.ok || !data.movedToHandle) {
				throw new Error(data.error || 'Erreur lors de la migration.');
			}
			activeMovedTo = data.movedToHandle;
			existingPasswordInput = '';
			moveSuccess = `Migration déclenchée vers @${data.movedToHandle} (${data.localFollowersTransferred ?? 0} abonné(s) locaux transférés, ${data.notifiedRemoteDomains ?? 0} instance(s) notifiée(s)).`;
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
		inviteError = '';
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

<SettingsCard title="Migration de compte">
	{#if !federationEnabled}
		<p class="card-hint">
			Cette instance est en mode privé (isolée) : la migration directe vers une autre instance n'est
			pas disponible. Utilisez l'export d'archive (.tar.gz) ci-dessus pour déplacer vos données.
		</p>
	{:else if currentMovedTo}
		<div class="moved-banner">
			<p>
				Ce compte est actuellement redirigé vers <strong>@{currentMovedTo}</strong>.
			</p>
			{#if inviteSuccess}
				<p class="msg-success" role="status">{inviteSuccess}</p>
			{/if}
			{#if inviteTargetLoginUrl}
				<p>
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						class="target-link"
						href={inviteTargetLoginUrl}
						target="_blank"
						rel="noopener noreferrer"
					>
						Se connecter sur votre nouvelle instance
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
			{/if}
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
			Pour transférer automatiquement vos contenus, vos abonnements et vos abonnés vers une autre
			instance, munissez-vous d'une clé d'invitation fournie par l'instance cible. Vos anciens likes
			et commentaires resteront visibles sur votre ancien profil avec un lien vers votre nouveau
			compte.
		</p>

		<div class="move-block">
			<div class="field-grid">
				<label class="field">
					<span class="field-label">Instance cible</span>
					<input
						type="text"
						class="text-input"
						placeholder="nouvelle-instance.org"
						bind:value={inviteTargetDomain}
					/>
				</label>

				<label class="field">
					<span class="field-label">Clé d'invitation</span>
					<input
						type="text"
						class="text-input"
						placeholder="Clé d'invitation de l'instance cible"
						bind:value={inviteCode}
					/>
				</label>

				<label class="field">
					<span class="field-label">Pseudo sur la nouvelle instance</span>
					<input
						type="text"
						class="text-input"
						placeholder="votre_pseudo"
						bind:value={newUsername}
					/>
				</label>

				<label class="field">
					<span class="field-label">Adresse e-mail</span>
					<input
						type="email"
						class="text-input"
						placeholder="vous@exemple.org"
						bind:value={newEmail}
					/>
				</label>

				<label class="field">
					<span class="field-label">Mot de passe du nouveau compte</span>
					<input
						type="password"
						class="text-input"
						placeholder="8 caractères minimum"
						bind:value={newPassword}
					/>
				</label>

				<label class="field">
					<span class="field-label">Votre mot de passe actuel</span>
					<input
						type="password"
						class="text-input"
						placeholder="Pour confirmer la migration"
						bind:value={currentPassword}
					/>
				</label>
			</div>

			<div class="actions-row">
				<button
					type="button"
					class="btn-secondary"
					disabled={!inviteTargetDomain.trim() ||
						!inviteCode.trim() ||
						!newUsername.trim() ||
						!newEmail.trim() ||
						isCheckingInvite ||
						isMigratingInvite}
					onclick={handleCheckInvite}
				>
					{isCheckingInvite ? 'Vérification...' : 'Vérifier la compatibilité'}
				</button>

				<button
					type="button"
					class="btn-primary"
					disabled={!inviteTargetDomain.trim() ||
						!inviteCode.trim() ||
						!newUsername.trim() ||
						!newEmail.trim() ||
						!newPassword.trim() ||
						!currentPassword.trim() ||
						isMigratingInvite}
					onclick={handleMigrateWithInvite}
				>
					{#if isMigratingInvite}
						Migration en cours...
					{:else if cleanInviteDomain}
						Migrer vers {cleanInviteDomain}
					{:else}
						Migrer mon compte
					{/if}
				</button>
			</div>

			{#if preflight}
				<div class={['preview-box', { 'preview-warn': !preflight.ok }]}>
					{#if preflight.ok}
						<strong>Compatible avec {preflight.targetDomain}</strong>
						<p>
							Clé d'invitation valide, pseudo disponible et espace disque suffisant ({formatSize(
								preflight.requiredBytes
							)} utilisés pour un quota par défaut de {formatSize(
								preflight.defaultStorageQuotaBytes
							)}).
						</p>
					{:else}
						<strong>Migration directe impossible pour le moment</strong>
						<p>{preflight.reason}</p>
					{/if}
				</div>
			{/if}

			{#if inviteError}
				<p class="msg-error" role="alert">{inviteError}</p>
			{/if}
			{#if inviteSuccess}
				<p class="msg-success" role="status">{inviteSuccess}</p>
			{/if}
		</div>

		<details class="existing-accordion">
			<summary class="accordion-summary">J'ai déjà un compte sur l'instance cible</summary>
			<div class="accordion-content">
				<p class="small-note">
					Utilisez cette option si vous avez déjà créé votre compte sur l'instance cible (par
					exemple pour demander à son administrateur d'augmenter votre quota disque avant d'importer
					votre archive).
				</p>

				<div class="move-block">
					<h4 class="sub-title">Sur l'instance cible</h4>
					{#if authorizedMoveFromHandle}
						<p class="small-note">
							{#if authorizedMoveFromHandle === '*'}
								Ce compte est actuellement prêt à recevoir une migration.
							{:else}
								Ancien compte actuellement autorisé : <strong>@{authorizedMoveFromHandle}</strong>
							{/if}
						</p>
					{/if}
					<button
						type="button"
						class="btn-secondary"
						disabled={isGeneratingToken}
						onclick={handleGenerateToken}
					>
						{isGeneratingToken ? 'Génération...' : 'Générer un jeton de migration'}
					</button>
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
					<h4 class="sub-title">Sur l'instance que vous quittez</h4>

					<label class="field">
						<span class="field-label">Domaine de l'instance cible</span>
						<input
							type="text"
							class="text-input"
							placeholder="nouvelle-instance.org"
							bind:value={existingTargetDomain}
						/>
					</label>

					<label class="field">
						<span class="field-label">Jeton de migration</span>
						<textarea
							class="text-input"
							rows="2"
							placeholder="Collez ici le jeton de migration généré sur l'instance cible"
							bind:value={moveTokenInput}></textarea>
					</label>

					<label class="field">
						<span class="field-label">Confirmez votre mot de passe</span>
						<input
							type="password"
							class="text-input"
							placeholder="Mot de passe actuel"
							bind:value={existingPasswordInput}
						/>
					</label>

					<button
						type="button"
						class="btn-primary"
						disabled={!existingTargetDomain.trim() ||
							!moveTokenInput.trim() ||
							!existingPasswordInput.trim() ||
							isExecuting}
						onclick={handleExecuteExistingMove}
					>
						{#if isExecuting}
							Migration en cours...
						{:else if cleanExistingDomain}
							Migrer vers {cleanExistingDomain}
						{:else}
							Migrer vers l'instance cible
						{/if}
					</button>

					{#if moveError}
						<p class="msg-error" role="alert">{moveError}</p>
					{/if}
					{#if moveSuccess}
						<p class="msg-success" role="status">{moveSuccess}</p>
					{/if}
				</div>
			</div>
		</details>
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

	.field-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 10px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.field-label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.sub-title {
		margin: 0;
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.actions-row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 2px;
	}

	.text-input {
		width: 100%;
		padding: 9px 12px;
		border-radius: 8px;
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-primary);
		font-size: 0.88rem;
		box-sizing: border-box;
	}

	.existing-accordion {
		margin-top: 18px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
		background: var(--bg-page);
		overflow: hidden;
	}

	.accordion-summary {
		padding: 11px 14px;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text-primary);
		cursor: pointer;
		user-select: none;
		list-style: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.accordion-summary::-webkit-details-marker {
		display: none;
	}

	.accordion-summary::after {
		content: '+';
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-secondary);
	}

	.existing-accordion[open] .accordion-summary::after {
		content: '−';
	}

	.accordion-content {
		padding: 12px 14px 16px;
		border-top: 1px solid var(--border-default);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.token-box {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		border-radius: 8px;
		background: var(--bg-card);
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

	.target-link {
		color: var(--accent);
		font-weight: 600;
		text-decoration: underline;
	}

	.divider {
		border: none;
		border-top: 1px solid var(--border-default);
		margin: 10px 0;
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
