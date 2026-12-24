<script lang="ts">
	import { resolve } from '$app/paths';
	import type { InstanceManifest } from '#lib/types/index.ts';

	interface Props {
		manifest: InstanceManifest;
		isPublicInstance: boolean;
		federationEnabled: boolean;
	}

	let { manifest, isPublicInstance, federationEnabled }: Props = $props();

	let copied = $state(false);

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

<!--
  @component FederationIdentityCard
  @domain admin
  @description Carte d'activation de la fédération et d'informations cryptographiques de l'instance locale.
  @responsibilities
  - Permettre d'activer ou désactiver la fédération (verrouillé si l'instance est privée).
  - Afficher le domaine canonique, la version du protocole, l'empreinte de clé Ed25519 et le lien vers le manifeste public.
-->

<section class="fed-card">
	<div class="card-header">
		<div>
			<h2>État de la fédération & identité du serveur</h2>
			<p class="subtitle">
				Permettez à votre serveur de se lier à des instances amies et d'échanger de façon signée
				(Ed25519).
			</p>
		</div>
		<span class={['status-pill', { active: isPublicInstance && federationEnabled }]}>
			{isPublicInstance && federationEnabled ? 'Fédération active' : 'Instance privée (isolée)'}
		</span>
	</div>

	{#if !isPublicInstance}
		<div class="notice-warning">
			Votre instance est actuellement en <strong>mode privé</strong> : elle reste isolée et
			n'échange aucune donnée avec les autres serveurs. Passez en mode public dans

			<a href={resolve('admin/settings')}>Paramètres du serveur</a>
			pour activer automatiquement la fédération.
		</div>
	{:else}
		<div class="notice-info">
			La fédération est automatiquement active car votre instance est en <strong>
				mode public
			</strong>. Ajoutez des instances amies ci-dessous pour partager un flux fédéré commun, ou
			bannissez un serveur indésirable. Pour isoler totalement cette instance, passez-la en mode
			privé dans
			<a href={resolve('admin/settings')}>Paramètres du serveur</a>.
		</div>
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
					href={resolve('.well-known/sauce-instance.json')}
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
	.status-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: 999px;
		background: var(--bg-subtle);
		color: var(--text-secondary);
		white-space: nowrap;
	}

	.status-pill.active {
		background: #dcfce7;
		color: var(--success-text);
	}

	.notice-warning {
		background: var(--warning-soft);
		border: 1px solid var(--warning-border);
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

	.notice-info {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		color: var(--text-secondary);
		padding: 12px 14px;
		border-radius: 8px;
		font-size: 0.86rem;
		line-height: 1.45;
	}

	.notice-info a {
		color: var(--accent-text);
		font-weight: 600;
	}

	.identity-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
	}

	.identity-item {
		background: var(--bg-page);
		border: 1px solid var(--border-subtle);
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
		color: var(--text-muted);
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
		color: var(--text-primary);
		word-break: break-all;
	}

	.fingerprint {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.btn-mini {
		border: 1px solid var(--border-strong);
		background: var(--bg-surface);
		color: var(--text-secondary);
		border-radius: 6px;
		padding: 4px 10px;
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-mini:hover {
		background: var(--bg-subtle);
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
