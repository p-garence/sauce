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

	const token = $derived(page.url.searchParams.get('token') || '');

	let newPassword = $state('');
	let confirmPassword = $state('');
	let error = $state('');
	let success = $state(false);
	let loading = $state(false);

	async function handleSubmit(e: Event) {
		e.preventDefault();
		if (!token) {
			error = 'Lien de réinitialisation invalide ou absent.';
			return;
		}

		if (newPassword.length < 8) {
			error = 'Le mot de passe doit comporter au moins 8 caractères.';
			return;
		}

		if (newPassword !== confirmPassword) {
			error = 'Les deux mots de passe ne correspondent pas.';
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
					error =
						'Ce lien de réinitialisation est invalide ou a expiré. Veuillez refaire une demande.';
				} else {
					error = err.message || 'Une erreur est survenue lors de la mise à jour.';
				}
			} else {
				success = true;

				setTimeout(async () => {
					await goto(resolve('login'), { replace: true });
				}, 2200);
			}
		} catch {
			error = 'Une erreur inattendue est survenue. Veuillez réessayer.';
		} finally {
			loading = false;
		}
	}
</script>

<main class="auth-container">
	<a href={resolve('login')} class="back-link">← Retour à la connexion</a>

	<div class="auth-box">
		<h2>Nouveau mot de passe</h2>

		{#if !token}
			<div class="error-box">
				Ce lien de réinitialisation est incomplet (jeton manquant). Veuillez formuler une nouvelle
				demande depuis la page de connexion.
			</div>
			<div class="action-footer">
				<a href={resolve('login')} class="submit-btn text-center">Faire une demande</a>
			</div>
		{:else if success}
			<div class="info-box">
				✓ Votre mot de passe a été mis à jour avec succès !<br />
				Redirection vers la page de connexion en cours...
			</div>
			<div class="action-footer">
				<a href={resolve('login')} class="submit-btn text-center">Se connecter immédiatement</a>
			</div>
		{:else}
			<p class="desc-text">Définissez votre nouveau mot de passe (au moins 8 caractères).</p>

			{#if error}
				<div class="error-box">{error}</div>
			{/if}

			<form onsubmit={handleSubmit} class="auth-form">
				<div class="input-group">
					<label for="newPassword">Nouveau mot de passe</label>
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
					<label for="confirmPassword">Confirmer le mot de passe</label>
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
					{loading ? 'Modification en cours...' : 'Mettre à jour mon mot de passe'}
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
