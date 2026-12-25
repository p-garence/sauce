<script lang="ts">
	/**
	 * @component ReinitialiserMotDePassePage
	 * @domain auth
	 * @description Page de définition d'un nouveau mot de passe suite à la réception d'un lien de récupération par e-mail.
	 *
	 * @responsibilities
	 * - Récupérer le jeton secret (token) depuis les paramètres de l'URL.
	 * - Valider la conformité du nouveau mot de passe (taille minimale, confirmation identique).
	 * - Consommer le jeton via Better-Auth (authClient.resetPassword) et gérer l'invalidation / expiration.
	 * - Rediriger vers la page de connexion dès confirmation.
	 */

	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import '#lib/styles/auth.css';
	import { goto } from '$app/navigation';
	import { authClient } from '#lib/auth-client.ts';
	import { t } from '#lib/i18n/index.ts';

	const token = $derived(page.url.searchParams.get('token') || '');

	let newPassword = $state('');
	let confirmPassword = $state('');
	let error = $state('');
	let success = $state(false);
	let loading = $state(false);

	async function handleSubmit(e: Event) {
		e.preventDefault();
		if (!token) {
			error = t('auth.resetPassword.errorMissingToken');
			return;
		}

		if (newPassword.length < 8) {
			error = t('auth.resetPassword.errorTooShort');
			return;
		}

		if (newPassword !== confirmPassword) {
			error = t('auth.resetPassword.errorMismatch');
			return;
		}

		loading = true;
		error = '';

		try {
			const { error: err } = await authClient.resetPassword({
				newPassword,
				token
			});

			if (err) {
				if (err.code === 'INVALID_TOKEN' || err.message?.toLowerCase().includes('token')) {
					error = t('auth.resetPassword.errorExpiredToken');
				} else {
					error = err.message || t('auth.resetPassword.errorUpdateFailed');
				}
			} else {
				success = true;

				setTimeout(async () => {
					await goto(resolve('login'), { replace: true });
				}, 2200);
			}
		} catch {
			error = t('auth.resetPassword.errorUnexpected');
		} finally {
			loading = false;
		}
	}
</script>

<main class="auth-container">
	<a href={resolve('login')} class="back-link">{t('auth.resetPassword.backToLogin')}</a>

	<div class="auth-box">
		<h2>{t('auth.resetPassword.title')}</h2>

		{#if !token}
			<div class="error-box">
				{t('auth.resetPassword.missingTokenBox')}
			</div>
			<div class="action-footer">
				<a href={resolve('login')} class="submit-btn text-center">
					{t('auth.resetPassword.requestNewLink')}
				</a>
			</div>
		{:else if success}
			<div class="info-box">
				{t('auth.resetPassword.successTitle')}<br />
				{t('auth.resetPassword.successRedirect')}
			</div>
			<div class="action-footer">
				<a href={resolve('login')} class="submit-btn text-center">
					{t('auth.resetPassword.loginNow')}
				</a>
			</div>
		{:else}
			<p class="desc-text">{t('auth.resetPassword.desc')}</p>

			{#if error}
				<div class="error-box">{error}</div>
			{/if}

			<form onsubmit={handleSubmit} class="auth-form">
				<div class="input-group">
					<label for="newPassword">{t('auth.resetPassword.newPasswordLabel')}</label>
					<input
						id="newPassword"
						type="password"
						bind:value={newPassword}
						minlength="8"
						required
						autocomplete="new-password"
					/>
				</div>

				<div class="input-group">
					<label for="confirmPassword">{t('auth.resetPassword.confirmPasswordLabel')}</label>
					<input
						id="confirmPassword"
						type="password"
						bind:value={confirmPassword}
						minlength="8"
						required
						autocomplete="new-password"
					/>
				</div>

				<button type="submit" class="submit-btn" disabled={loading}>
					{loading ? t('auth.resetPassword.submitting') : t('auth.resetPassword.submit')}
				</button>
			</form>
		{/if}
	</div>
</main>

<style>
	h2 {
		margin: 0 0 12px 0;
		font-size: 1.5rem;
		text-align: center;
	}
	.desc-text {
		margin-bottom: 16px;
	}
	.error-box {
		margin-bottom: 16px;
	}
	.info-box {
		padding: 16px;
		font-size: 0.95rem;
		line-height: 1.5;
		text-align: center;
		margin-bottom: 16px;
	}
	.submit-btn {
		display: block;
		padding: 14px;
		background-color: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-sm);
		font-size: 1rem;
		font-weight: bold;
		cursor: pointer;
		margin-top: 8px;
		text-decoration: none;
		box-sizing: border-box;
		transition: background-color var(--transition-fast);
	}
	.submit-btn:hover:not(:disabled) {
		background-color: var(--accent-hover);
	}
	.submit-btn:disabled {
		opacity: 0.7;
		cursor: not-allowed;
	}
	.text-center {
		text-align: center;
	}
	.action-footer {
		margin-top: 16px;
	}
	.back-link {
		align-self: flex-start;
		margin-bottom: 20px;
		color: var(--text-muted);
		text-decoration: none;
		font-weight: bold;
	}
	.back-link:hover {
		color: var(--text-primary);
	}
</style>
