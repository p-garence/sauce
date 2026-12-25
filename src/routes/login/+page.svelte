<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import '#lib/styles/auth.css';

	let { form } = $props();

	let instanceName = $derived(
		page.data.instanceSettings?.generalSettings?.instanceName?.trim() || ''
	);
	let instanceDescription = $derived(
		page.data.instanceSettings?.generalSettings?.instanceDescription?.trim() || ''
	);
	let instanceIconUrl = $derived(
		page.data.instanceSettings?.generalSettings?.instanceIconUrl?.trim() || null
	);
	let hasInstanceRules = $derived(
		Boolean(page.data.instanceSettings?.generalSettings?.instanceRules?.trim())
	);
	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);

	// Modes : 'login' | 'register' | 'forgot'
	let mode = $state<'login' | 'register' | 'forgot'>('login');

	// États de connexion
	let identifier = $state('');
	let secretKey = $state('');
	let error = $state('');
	let loading = $state(false);

	// États de réinitialisation de mot de passe
	let forgotEmail = $state('');
	let forgotLoading = $state(false);
	let forgotSuccess = $state(false);
	let forgotError = $state('');

	async function handleLogin(e: Event) {
		e.preventDefault();
		const trimmedIdentifier = identifier.trim();
		const trimmedPassword = secretKey;

		if (!trimmedIdentifier || !trimmedPassword) {
			error = 'Veuillez renseigner votre email et votre mot de passe.';
			return;
		}

		// Si l'utilisateur a saisi un nom d'utilisateur au lieu d'un email
		if (!trimmedIdentifier.includes('@') || !trimmedIdentifier.includes('.')) {
			error = 'Veuillez saisir une adresse email valide (ex: exemple@domaine.com).';
			return;
		}

		loading = true;
		error = '';

		try {
			const res = await authClient.signIn.email({
				email: trimmedIdentifier,
				password: trimmedPassword
			});

			if (res?.error) {
				error = 'Identifiant ou mot de passe incorrect.';
			} else if (res?.data) {
				const loggedUser = res.data.user as { isBanned?: boolean } | undefined;
				if (loggedUser?.isBanned) {
					await goto(resolve('banned'), { replace: true, invalidateAll: true });
				} else {
					const rawRedirect = page.url.searchParams.get('redirectTo')?.trim() || '';
					if (rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')) {
						// eslint-disable-next-line svelte/no-navigation-without-resolve
						await goto(rawRedirect, { replace: true, invalidateAll: true });
					} else {
						await goto(resolve('flux'), { replace: true, invalidateAll: true });
					}
				}
			} else {
				error = 'Identifiant ou mot de passe incorrect.';
			}
		} catch (err: unknown) {
			console.error('Erreur lors de la connexion:', err);
			error = 'Identifiant ou mot de passe incorrect.';
		} finally {
			loading = false;
		}
	}

	async function handleRequestReset(e: Event) {
		e.preventDefault();
		if (!forgotEmail) return;
		forgotLoading = true;
		forgotError = '';
		forgotSuccess = false;

		try {
			const { error: err } = await authClient.requestPasswordReset({
				email: forgotEmail
			});
			if (err) {
				forgotError = err.message || 'Une erreur est survenue lors de la demande.';
			} else {
				forgotSuccess = true;
			}
		} catch {
			forgotError = 'Une erreur inattendue est survenue. Veuillez réessayer.';
		} finally {
			forgotLoading = false;
		}
	}
</script>

<main class="auth-container">
	{#if instanceName || instanceDescription || instanceIconUrl || hasInstanceRules}
		<header class="instance-intro">
			{#if instanceIconUrl}
				<img src={instanceIconUrl} alt={instanceName || 'Logo'} class="instance-login-logo" />
			{/if}
			{#if instanceName}
				<h1>{instanceName}</h1>
			{/if}
			{#if instanceDescription}
				<p>{instanceDescription}</p>
			{/if}
			{#if hasInstanceRules}
				<a href={resolve('regles')} class="rules-btn">Règles de l'instance</a>
			{/if}
		</header>
	{/if}

	<div class="auth-box">
		{#if mode !== 'forgot'}
			<div class="tabs">
				<button
					type="button"
					class={{ active: mode === 'login' }}
					onclick={() => {
						mode = 'login';
						error = '';
					}}
				>
					Connexion
				</button>
				<button
					type="button"
					class={{ active: mode === 'register' }}
					onclick={() => {
						mode = 'register';
						error = '';
					}}
				>
					J'ai une clé
				</button>
			</div>
		{/if}

		{#if mode === 'login'}
			<form onsubmit={handleLogin} class="auth-form" novalidate>
				<h2>Bon retour</h2>
				{#if error}<div class="error-box">{error}</div>{/if}

				<div class="input-group">
					<label for="identifier">Email</label>
					<input
						id="identifier"
						type="text"
						placeholder="nom@exemple.com"
						bind:value={identifier}
						autocomplete="email"
						required
					/>
				</div>
				<div class="input-group">
					<label for="secretKey">Mot de passe</label>
					<input
						id="secretKey"
						type="password"
						placeholder="••••••••"
						bind:value={secretKey}
						autocomplete="current-password"
						required
					/>
				</div>
				<div class="forgot-link-wrapper">
					<button
						type="button"
						class="link-btn"
						onclick={() => {
							mode = 'forgot';
							forgotEmail = identifier && identifier.includes('@') ? identifier : '';
							forgotSuccess = false;
							forgotError = '';
						}}
					>
						Mot de passe oublié ?
					</button>
				</div>
				<button type="submit" disabled={loading}>
					{loading ? 'Connexion en cours...' : 'Se connecter'}
				</button>
			</form>
		{:else if mode === 'forgot'}
			<form onsubmit={handleRequestReset} class="auth-form">
				<h2>Mot de passe oublié</h2>
				<p class="desc-text">
					Saisissez l'adresse e-mail associée à votre compte pour recevoir un lien de
					réinitialisation.
				</p>

				{#if forgotSuccess}
					<div class="info-box">
						Un e-mail vous a été envoyé si un compte correspond à cette adresse. Pensez à vérifier
						vos spams.
					</div>
				{/if}
				{#if forgotError}
					<div class="error-box">{forgotError}</div>
				{/if}

				{#if !forgotSuccess}
					<div class="input-group">
						<label for="forgotEmail">Email</label>
						<input id="forgotEmail" type="email" bind:value={forgotEmail} required />
					</div>
					<button type="submit" disabled={forgotLoading}>
						{forgotLoading ? 'Envoi en cours...' : 'Envoyer le lien de récupération'}
					</button>
				{/if}

				<div class="back-action-wrapper">
					<button
						type="button"
						class="link-btn"
						onclick={() => {
							mode = 'login';
							forgotSuccess = false;
							forgotError = '';
						}}
					>
						← Revenir à la connexion
					</button>
				</div>
			</form>
		{:else}
			<form
				method="POST"
				action="?/registerWithKey"
				class="auth-form"
				novalidate
				{@attach enhance(() => {
					loading = true;
					return async ({ update }) => {
						try {
							// reset: false empêche d'effacer les champs en cas d'erreur
							await update({ reset: false });
						} finally {
							loading = false;
						}
					};
				})}
			>
				<h2>Rejoindre le réseau</h2>

				{#if form?.message}<div class="error-box">{form.message}</div>{/if}

				<div class="input-group">
					<label for="inviteKey">Clé d'invitation (Obligatoire)</label>
					<input id="inviteKey" name="inviteKey" type="text" placeholder="INV-XXXXX" required />
				</div>
				<div class="input-group">
					<label for="username">Nom d'utilisateur</label>
					<input
						id="username"
						name="username"
						type="text"
						placeholder="pseudo"
						autocomplete="username"
						required
					/>
				</div>
				<div class="input-group">
					<label for="email">Email</label>
					<input
						id="email"
						name="email"
						type="email"
						placeholder="exemple@domaine.com"
						autocomplete="email"
						required
					/>
				</div>
				<div class="input-group">
					<label for="password">Mot de passe (8 caractères minimum)</label>
					<input
						id="password"
						name="password"
						type="password"
						placeholder="Min. 8 caractères"
						autocomplete="new-password"
						required
					/>
				</div>

				<button type="submit" disabled={loading}>
					{loading ? 'Création en cours...' : 'Créer mon compte'}
				</button>
			</form>
		{/if}
	</div>

	{#if isPublicInstance}
		<div class="public-access-card">
			<p>Découvrir les publications publiques sans compte</p>
			<a href={resolve('public')} class="btn-public-access">Voir la partie publique</a>
		</div>
	{/if}
</main>

<style>
	.instance-intro {
		width: 100%;
		max-width: 400px;
		text-align: center;
		margin-bottom: 20px;
	}
	.instance-intro h1 {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
	}
	.instance-intro p {
		margin: 6px 0 0;
		font-size: 0.92rem;
		color: var(--text-muted);
		line-height: 1.45;
	}
	.public-access-card {
		margin-top: 16px;
		width: 100%;
		max-width: 400px;
		background: var(--bg-surface);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-lg);
		padding: 16px 20px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		box-sizing: border-box;
	}
	.public-access-card p {
		margin: 0;
		font-size: 0.88rem;
		color: var(--text-secondary);
	}
	.btn-public-access {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		padding: 10px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-primary);
		text-decoration: none;
		font-size: 0.92rem;
		font-weight: 600;
		box-sizing: border-box;
		transition:
			background 0.15s ease,
			border-color 0.15s ease;
	}
	.btn-public-access:hover {
		background: var(--bg-subtle);
		border-color: var(--text-faint);
	}

	.tabs {
		display: flex;
		margin-bottom: 24px;
		border-bottom: 2px solid var(--border-subtle);
	}
	.tabs button {
		flex: 1;
		background: none;
		border: none;
		padding: 12px;
		font-weight: bold;
		color: var(--text-faint);
		cursor: pointer;
		border-bottom: 2px solid transparent;
		margin-bottom: -2px;
	}
	.tabs button.active {
		color: var(--text-primary);
		border-bottom-color: var(--text-primary);
	}

	.auth-form h2 {
		margin: 0 0 8px 0;
		font-size: 1.5rem;
		text-align: center;
	}
	button[type='submit'] {
		padding: 14px;
		background-color: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-sm);
		font-size: 1rem;
		font-weight: bold;
		cursor: pointer;
		margin-top: 8px;
		transition: background-color var(--transition-fast);
	}
	button[type='submit']:hover:not(:disabled) {
		background-color: var(--accent-hover);
	}
	button:disabled {
		opacity: 0.7;
		cursor: not-allowed;
	}
	.forgot-link-wrapper {
		display: flex;
		justify-content: flex-end;
		margin-top: -6px;
	}
	.link-btn {
		background: none;
		border: none;
		padding: 0;
		color: var(--text-muted);
		font-size: 0.85rem;
		text-decoration: underline;
		cursor: pointer;
	}
	.link-btn:hover {
		color: var(--text-primary);
	}
	.back-action-wrapper {
		display: flex;
		justify-content: center;
		margin-top: 8px;
	}
	.instance-login-logo {
		width: 64px;
		height: 64px;
		border-radius: var(--radius-xl);
		object-fit: cover;
		border: 1px solid var(--border-subtle);
		margin: 0 auto 10px;
		display: block;
	}
	.rules-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		margin-top: 10px;
		padding: 6px 14px;
		border-radius: var(--radius-full);
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-primary);
		font-size: 0.82rem;
		font-weight: 600;
		text-decoration: none;
	}
</style>
