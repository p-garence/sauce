<!--
  @component FederationIdentityCard
  @domain admin
  @description Carte d'activation de la fédération et d'informations cryptographiques de l'instance locale.
  @responsibilities
  - Permettre d'activer ou désactiver la fédération (verrouillé si l'instance est privée).
  - Afficher le domaine canonique, la version du protocole, l'empreinte de clé Ed25519 et le lien vers le manifeste public.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { InstanceManifest } from '$lib/server/federation/types';

	interface Props {
		manifest: InstanceManifest;
		isPublicInstance: boolean;
		federationEnabled: boolean;
	}

	let { manifest, isPublicInstance, federationEnabled }: Props = $props();

	let copied = $state(false);
	let toggling = $state(false);

	async function copyDomain() {
		try {
			await navigator.clipboard.writeText(manifest.domain);
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 2000);
		} catch {
			// Ignorer si presse-papier bloqué
		}
	}
</script>

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>État de la fédération & identité du serveur</h2>
			<p class="subtitle">
				Permettez à votre serveur de se lier à des instances amies et d'échanger de façon signée
				(Ed25519).
			</p>
		</div>
		<span class="status-pill" class:active={isPublicInstance && federationEnabled}>
			{isPublicInstance && federationEnabled ? 'Fédération active' : 'Fédération désactivée'}
		</span>
	</div>

	{#if !isPublicInstance}
		<div class="notice-warning">
			Votre instance est actuellement en <strong>mode privé</strong>. Activez d'abord le mode public
			dans <a href={resolve('/admin/settings')}>Paramètres du serveur</a> pour pouvoir utiliser la fédération.
		</div>
	{:else}
		<form
			method="POST"
			action="?/toggleFederation"
			class="toggle-row"
			use:enhance={() => {
				toggling = true;
				return async ({ update }) => {
					await update();
					toggling = false;
				};
			}}
		>
			<input type="hidden" name="enabled" value={String(!federationEnabled)} />
			<div class="toggle-info">
				<strong>Activer la fédération sur ce serveur</strong>
				<p>
					Lorsque désactivée, votre serveur reste isolé et rejette toute demande d'amitié ou requête
					inter-instances.
				</p>
			</div>
			<button type="submit" class="btn-toggle" class:danger={federationEnabled} disabled={toggling}>
				{#if toggling}
					Mise à jour…
				{:else if federationEnabled}
					Désactiver
				{:else}
					Activer
				{/if}
			</button>
		</form>
	{/if}

	<div class="identity-grid">
		<div class="identity-item">
			<span class="meta-label">Domaine canonique</span>
			<div class="meta-value-row">
				<code>{manifest.domain}</code>
				<button type="button" class="btn-mini" onclick={copyDomain}>
					{copied ? 'Copié' : 'Copier'}
				</button>
			</div>
		</div>

		<div class="identity-item">
			<span class="meta-label">Protocole & logiciel</span>
			<div class="meta-value-row">
				<code>{manifest.software} v{manifest.version} (protocole {manifest.protocolVersion})</code>
			</div>
		</div>

		<div class="identity-item full">
			<span class="meta-label">Empreinte clé publique Ed25519 (SHA-256)</span>
			<div class="meta-value-row">
				<code class="fingerprint">{manifest.fingerprint}</code>
			</div>
		</div>

		<div class="identity-item full">
			<span class="meta-label">Manifeste public de découverte</span>
			<div class="meta-value-row">
				<a
					href={resolve('/.well-known/sauce-instance.json')}
					target="_blank"
					rel="noopener noreferrer"
					class="manifest-link"
				>
					/.well-known/sauce-instance.json
				</a>
			</div>
		</div>
	</div>
</section>

<style>
	.fed-card {
		background: #ffffff;
		border: 1px solid #e5e7eb;
		border-radius: 12px;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.card-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}

	.card-header h2 {
		margin: 0;
		font-size: 1.1rem;
		color: #111827;
	}

	.subtitle {
		margin: 4px 0 0;
		font-size: 0.88rem;
		color: #6b7280;
	}

	.status-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: 999px;
		background: #f3f4f6;
		color: #4b5563;
		white-space: nowrap;
	}

	.status-pill.active {
		background: #dcfce7;
		color: #166534;
	}

	.notice-warning {
		background: #fffbeb;
		border: 1px solid #fde68a;
		color: #92400e;
		padding: 12px 14px;
		border-radius: 8px;
		font-size: 0.88rem;
		line-height: 1.45;
	}

	.notice-warning a {
		color: #92400e;
		font-weight: 600;
	}

	.toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px;
		border-radius: 10px;
		background: #f9fafb;
		border: 1px solid #e5e7eb;
		flex-wrap: wrap;
	}

	.toggle-info strong {
		display: block;
		font-size: 0.94rem;
		color: #111827;
	}

	.toggle-info p {
		margin: 3px 0 0;
		font-size: 0.83rem;
		color: #6b7280;
	}

	.btn-toggle {
		border: none;
		border-radius: 8px;
		padding: 9px 16px;
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
		background: #111827;
		color: #ffffff;
	}

	.btn-toggle.danger {
		background: #dc2626;
	}

	.btn-toggle:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.identity-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
	}

	.identity-item {
		background: #f9fafb;
		border: 1px solid #f1f5f9;
		border-radius: 8px;
		padding: 10px 12px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.identity-item.full {
		grid-column: 1 / -1;
	}

	.meta-label {
		font-size: 0.76rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: #6b7280;
	}

	.meta-value-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		flex-wrap: wrap;
	}

	code {
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.84rem;
		color: #111827;
		word-break: break-all;
	}

	.fingerprint {
		font-size: 0.8rem;
		color: #374151;
	}

	.btn-mini {
		border: 1px solid #d1d5db;
		background: #ffffff;
		color: #374151;
		border-radius: 6px;
		padding: 4px 10px;
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-mini:hover {
		background: #f3f4f6;
	}

	.manifest-link {
		font-size: 0.86rem;
		color: #2563eb;
		text-decoration: none;
		font-weight: 500;
	}

	.manifest-link:hover {
		text-decoration: underline;
	}
</style>
