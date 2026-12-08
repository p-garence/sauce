<!--
@component
@domain auth
@description Page d'information affichée lorsqu'un compte utilisateur est banni de l'instance.
@responsibilities Informer l'utilisateur de la suspension de son compte, fournir un accès au ticket de support et permettre la déconnexion.
-->
<script lang="ts">
	import { authClient } from '$lib/auth-client';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let isSigningOut = $state(false);
	let showTicketNotice = $state(false);

	async function handleSignOut() {
		isSigningOut = true;
		try {
			await authClient.signOut();
		} catch {
			// Ignorer les erreurs réseau éventuelles
		} finally {
			await goto(resolve('/login'), { replaceState: true });
		}
	}

	function handleOpenTicket() {
		// La gestion des tickets sera branchée dans un second temps
		showTicketNotice = true;
	}
</script>

<svelte:head>
	<title
		>Compte suspendu - {data.instanceSettings?.generalSettings?.instanceName?.trim() ||
			'Sauce et Ail'}</title
	>
</svelte:head>

<main class="banned-container">
	<div class="banned-card">
		<div class="icon-wrapper" aria-hidden="true">
			<svg
				width="48"
				height="48"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<circle cx="12" cy="12" r="10" />
				<line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
			</svg>
		</div>

		<h1>Vous avez été banni.</h1>
		<p class="desc">L'accès à votre compte a été suspendu par un administrateur du serveur.</p>

		{#if showTicketNotice}
			<div class="ticket-notice" role="alert">
				Le système de tickets sera bientôt disponible pour faire appel ou contacter
				l'administration.
			</div>
		{/if}

		<div class="actions">
			<button type="button" class="btn btn-primary" onclick={handleOpenTicket}>
				Voir le ticket
			</button>

			<button
				type="button"
				class="btn btn-secondary"
				disabled={isSigningOut}
				onclick={handleSignOut}
			>
				{isSigningOut ? 'Déconnexion...' : 'Se déconnecter'}
			</button>
		</div>
	</div>
</main>

<style>
	.banned-container {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-height: 100vh;
		min-height: 100dvh;
		padding: var(--space-4);
		background-color: var(--bg-default);
	}

	.banned-card {
		background-color: var(--bg-surface);
		border: 1px solid var(--border-color);
		border-radius: 16px;
		padding: var(--space-8) var(--space-6);
		width: 100%;
		max-width: 440px;
		text-align: center;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
	}

	.icon-wrapper {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 80px;
		height: 80px;
		border-radius: 50%;
		background-color: #fee2e2;
		color: #dc2626;
		margin-bottom: var(--space-4);
	}

	h1 {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-default);
		margin: 0 0 var(--space-2) 0;
	}

	.desc {
		font-size: 0.95rem;
		color: var(--text-muted);
		line-height: 1.5;
		margin: 0 0 var(--space-6) 0;
	}

	.ticket-notice {
		background-color: #f3f4f6;
		color: var(--text-default);
		border: 1px solid var(--border-color);
		padding: var(--space-3);
		border-radius: 8px;
		font-size: 0.85rem;
		line-height: 1.4;
		margin-bottom: var(--space-4);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.btn {
		width: 100%;
		padding: 12px 16px;
		border-radius: 8px;
		font-size: 0.95rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s ease;
		border: none;
	}

	.btn-primary {
		background-color: #1a1a1a;
		color: white;
	}

	.btn-primary:hover {
		background-color: #333333;
	}

	.btn-secondary {
		background-color: transparent;
		color: var(--text-muted);
		border: 1px solid var(--border-color);
	}

	.btn-secondary:hover:not(:disabled) {
		background-color: #f9fafb;
		color: var(--text-default);
	}

	.btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
