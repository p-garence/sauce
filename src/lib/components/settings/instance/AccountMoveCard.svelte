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
	import { t } from '#lib/i18n/index.ts';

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
		if (!bytes || bytes <= 0) return `0 ${t('settings.instance.sizeUnitMb')}`;
		const mb = bytes / (1024 * 1024);
		if (mb >= 1024) return `${(mb / 1024).toFixed(2)} ${t('settings.instance.sizeUnitGb')}`;
		return `${mb.toFixed(1)} ${t('settings.instance.sizeUnitMb')}`;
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
				throw new Error(data.error || t('settings.instance.moveCheckError'));
			}
			preflight = data.preflight;
		} catch (err) {
			inviteError =
				err instanceof Error ? err.message : t('settings.instance.moveCheckErrorGeneric');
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
				throw new Error(data.error || t('settings.instance.moveError'));
			}
			activeMovedTo = data.targetHandle;
			newPassword = '';
			currentPassword = '';
			inviteTargetLoginUrl = data.targetUrl || '';
			const postsCount = data.importReport?.importedPosts ?? 0;
			const localFollowers = data.moveReport?.localFollowersTransferred ?? 0;
			const remoteDomains = data.moveReport?.notifiedRemoteDomains ?? 0;
			inviteSuccess = t('settings.instance.moveInviteSuccess', {
				handle: data.targetHandle,
				posts: postsCount,
				localFollowers,
				remoteDomains
			});
		} catch (err) {
			inviteError = err instanceof Error ? err.message : t('settings.instance.moveErrorGeneric');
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
			if (!res.ok || !data.token)
				throw new Error(data.error || t('settings.instance.moveTokenError'));
			generatedToken = data.token;
		} catch (err) {
			tokenError = err instanceof Error ? err.message : t('settings.instance.moveGenericError');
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
				throw new Error(data.error || t('settings.instance.moveErrorGeneric'));
			}
			activeMovedTo = data.movedToHandle;
			existingPasswordInput = '';
			moveSuccess = t('settings.instance.moveExecuteSuccess', {
				handle: data.movedToHandle,
				localFollowers: data.localFollowersTransferred ?? 0,
				remoteDomains: data.notifiedRemoteDomains ?? 0
			});
		} catch (err) {
			moveError = err instanceof Error ? err.message : t('settings.instance.moveErrorGeneric');
		} finally {
			isExecuting = false;
		}
	}

	async function handleCancelMove() {
		if (!confirm(t('settings.instance.moveCancelConfirm'))) return;
		isCancelling = true;
		moveError = '';
		inviteError = '';
		try {
			const res = await fetch('/api/account/move/cancel', { method: 'POST' });
			if (!res.ok) throw new Error(t('settings.instance.moveCancelError'));
			activeMovedTo = '';
			moveSuccess = t('settings.instance.moveCancelSuccess');
		} catch (err) {
			moveError = err instanceof Error ? err.message : t('settings.instance.moveGenericError');
		} finally {
			isCancelling = false;
		}
	}
</script>

<SettingsCard title={t('settings.instance.moveTitle')}>
	{#if !federationEnabled}
		<p class="card-hint">
			{t('settings.instance.moveDisabledHint')}
		</p>
	{:else if currentMovedTo}
		<div class="moved-banner">
			<p>
				{t('settings.instance.moveRedirectedPrefix')} <strong>@{currentMovedTo}</strong>.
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
						{t('settings.instance.moveTargetLoginLink')}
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
				{isCancelling
					? t('settings.instance.moveCancelling')
					: t('settings.instance.moveCancelButton')}
			</button>
		</div>
	{:else}
		<p class="card-hint">
			{t('settings.instance.moveHint')}
		</p>

		<div class="move-block">
			<div class="field-grid">
				<label class="field">
					<span class="field-label">{t('settings.instance.moveTargetInstanceLabel')}</span>
					<input
						type="text"
						class="text-input"
						placeholder={t('settings.instance.moveTargetInstancePlaceholder')}
						bind:value={inviteTargetDomain}
					/>
				</label>

				<label class="field">
					<span class="field-label">{t('settings.instance.moveInviteCodeLabel')}</span>
					<input
						type="text"
						class="text-input"
						placeholder={t('settings.instance.moveInviteCodePlaceholder')}
						bind:value={inviteCode}
					/>
				</label>

				<label class="field">
					<span class="field-label">{t('settings.instance.moveNewUsernameLabel')}</span>
					<input
						type="text"
						class="text-input"
						placeholder={t('settings.instance.moveNewUsernamePlaceholder')}
						bind:value={newUsername}
					/>
				</label>

				<label class="field">
					<span class="field-label">{t('settings.instance.moveEmailLabel')}</span>
					<input
						type="email"
						class="text-input"
						placeholder={t('settings.instance.moveEmailPlaceholder')}
						bind:value={newEmail}
					/>
				</label>

				<label class="field">
					<span class="field-label">{t('settings.instance.moveNewPasswordLabel')}</span>
					<input
						type="password"
						class="text-input"
						placeholder={t('settings.instance.moveNewPasswordPlaceholder')}
						bind:value={newPassword}
					/>
				</label>

				<label class="field">
					<span class="field-label">{t('settings.instance.moveCurrentPasswordLabel')}</span>
					<input
						type="password"
						class="text-input"
						placeholder={t('settings.instance.moveCurrentPasswordPlaceholder')}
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
					{isCheckingInvite
						? t('settings.instance.moveChecking')
						: t('settings.instance.moveCheckButton')}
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
						{t('settings.instance.moveMigrating')}
					{:else if cleanInviteDomain}
						{t('settings.instance.moveMigrateToDomain', { domain: cleanInviteDomain })}
					{:else}
						{t('settings.instance.moveMigrateMyAccount')}
					{/if}
				</button>
			</div>

			{#if preflight}
				<div class={['preview-box', { 'preview-warn': !preflight.ok }]}>
					{#if preflight.ok}
						<strong>
							{t('settings.instance.movePreflightOkTitle', { domain: preflight.targetDomain })}
						</strong>
						<p>
							{t('settings.instance.movePreflightOkDesc', {
								used: formatSize(preflight.requiredBytes),
								quota: formatSize(preflight.defaultStorageQuotaBytes)
							})}
						</p>
					{:else}
						<strong>{t('settings.instance.movePreflightFailTitle')}</strong>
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
			<summary class="accordion-summary">{t('settings.instance.moveExistingAccordion')}</summary>
			<div class="accordion-content">
				<p class="small-note">
					{t('settings.instance.moveExistingNote')}
				</p>

				<div class="move-block">
					<h4 class="sub-title">{t('settings.instance.moveOnTargetTitle')}</h4>
					{#if authorizedMoveFromHandle}
						<p class="small-note">
							{#if authorizedMoveFromHandle === '*'}
								{t('settings.instance.moveAuthorizedAny')}
							{:else}
								{t('settings.instance.moveAuthorizedPrefix')}
								<strong>@{authorizedMoveFromHandle}</strong>
							{/if}
						</p>
					{/if}
					<button
						type="button"
						class="btn-secondary"
						disabled={isGeneratingToken}
						onclick={handleGenerateToken}
					>
						{isGeneratingToken
							? t('settings.instance.moveGeneratingToken')
							: t('settings.instance.moveGenerateTokenButton')}
					</button>
					{#if tokenError}
						<p class="msg-error" role="alert">{tokenError}</p>
					{/if}
					{#if generatedToken}
						<div class="token-box">
							<code class="token-code">{generatedToken}</code>
							<button type="button" class="btn-secondary" onclick={copyToken}>
								{copiedToken
									? t('settings.instance.moveTokenCopied')
									: t('settings.instance.moveTokenCopy')}
							</button>
						</div>
					{/if}
				</div>

				<hr class="divider" />

				<div class="move-block">
					<h4 class="sub-title">{t('settings.instance.moveOnSourceTitle')}</h4>

					<label class="field">
						<span class="field-label">{t('settings.instance.moveExistingDomainLabel')}</span>
						<input
							type="text"
							class="text-input"
							placeholder={t('settings.instance.moveTargetInstancePlaceholder')}
							bind:value={existingTargetDomain}
						/>
					</label>

					<label class="field">
						<span class="field-label">{t('settings.instance.moveTokenLabel')}</span>
						<textarea
							class="text-input"
							rows="2"
							placeholder={t('settings.instance.moveTokenPlaceholder')}
							bind:value={moveTokenInput}></textarea>
					</label>

					<label class="field">
						<span class="field-label">{t('settings.instance.moveConfirmPasswordLabel')}</span>
						<input
							type="password"
							class="text-input"
							placeholder={t('settings.instance.moveConfirmPasswordPlaceholder')}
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
							{t('settings.instance.moveMigrating')}
						{:else if cleanExistingDomain}
							{t('settings.instance.moveMigrateToDomain', { domain: cleanExistingDomain })}
						{:else}
							{t('settings.instance.moveMigrateToTarget')}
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
		border-radius: var(--radius-md);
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
		border-radius: var(--radius-md);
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
		border-radius: var(--radius-md);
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
