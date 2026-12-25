<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '#lib/i18n/index.ts';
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
			<h2>{t('admin.federation.identity.title')}</h2>
			<p class="subtitle">
				{t('admin.federation.identity.subtitle')}
			</p>
		</div>
		<span class={['status-pill', { active: isPublicInstance && federationEnabled }]}>
			{isPublicInstance && federationEnabled
				? t('admin.federation.identity.statusActive')
				: t('admin.federation.identity.statusPrivate')}
		</span>
	</div>

	{#if !isPublicInstance}
		<div class="notice-warning">
			{t('admin.federation.identity.privateNoticeStart')}
			<strong>{t('admin.federation.identity.privateMode')}</strong>
			{t('admin.federation.identity.privateNoticeMid')}
			<a href={resolve('admin/settings')}>{t('admin.federation.identity.settingsLink')}</a>
			{t('admin.federation.identity.privateNoticeEnd')}
		</div>
	{:else}
		<div class="notice-info">
			{t('admin.federation.identity.publicNoticeStart')}
			<strong>{t('admin.federation.identity.publicMode')}</strong>{t(
				'admin.federation.identity.publicNoticeEnd'
			)}
			<a href={resolve('admin/settings')}>{t('admin.federation.identity.settingsLink')}</a>.
		</div>
	{/if}

	<div class="identity-grid">
		<div class="identity-item">
			<span class="meta-label">{t('admin.federation.identity.canonicalDomain')}</span>
			<div class="meta-value-row">
				<code>{manifest.domain}</code>
				<button type="button" class="btn-mini" onclick={copyDomain}>
					{copied ? t('admin.federation.identity.copied') : t('admin.federation.identity.copy')}
				</button>
			</div>
		</div>

		<div class="identity-item">
			<span class="meta-label">{t('admin.federation.identity.protocolLabel')}</span>
			<div class="meta-value-row">
				<code>
					{t('admin.federation.identity.protocolValue', {
						software: manifest.software,
						version: manifest.version,
						protocol: manifest.protocolVersion
					})}
				</code>
			</div>
		</div>

		<div class="identity-item full">
			<span class="meta-label">{t('admin.federation.identity.fingerprintLabel')}</span>
			<div class="meta-value-row">
				<code class="fingerprint">{manifest.fingerprint}</code>
			</div>
		</div>

		<div class="identity-item full">
			<span class="meta-label">{t('admin.federation.identity.manifestLabel')}</span>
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
	.notice-warning {
		background: var(--warning-soft);
		border: 1px solid var(--warning-border);
		color: var(--warning-text);
		padding: 12px 14px;
		border-radius: var(--radius-md);
		font-size: 0.88rem;
		line-height: 1.45;
	}

	.notice-warning a {
		color: var(--warning-text);
		font-weight: 600;
	}

	.notice-info {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		color: var(--text-secondary);
		padding: 12px 14px;
		border-radius: var(--radius-md);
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
		border-radius: var(--radius-md);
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
		border-radius: var(--radius-sm);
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
		color: var(--accent-text);
		text-decoration: none;
		font-weight: 500;
	}

	.manifest-link:hover {
		text-decoration: underline;
	}
</style>
