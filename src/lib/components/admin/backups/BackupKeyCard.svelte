<script lang="ts">
	/**
	 * @component BackupKeyCard
	 * @domain admin/backups
	 * @description Carte de gestion de la clé maîtresse AES-256 (copie et rotation).
	 */

	import { enhance } from '$app/forms';

	interface Props {
		masterKey: string;
	}

	let { masterKey }: Props = $props();

	let keyCopied = $state(false);
	let isRotatingKey = $state(false);

	async function copyKeyToClipboard() {
		if (!masterKey) return;
		try {
			await navigator.clipboard.writeText(masterKey);
			keyCopied = true;
			setTimeout(() => (keyCopied = false), 3000);
		} catch (e) {
			console.error('Erreur lors de la copie de la clé:', e);
		}
	}
</script>

<div class="card security-card">
	<div class="card-header">
		<div>
			<h2>Clé de déchiffrement des sauvegardes (AES-256)</h2>
			<p>
				Cette clé maîtresse chiffre toutes les archives envoyées vers vos espaces Cloud distants.
			</p>
		</div>
	</div>

	<div class="security-warning">
		<strong>Conservation obligatoire en lieu sûr</strong>
		<p>
			La clé n'est jamais transmise au serveur distant. Sans elle, il sera strictement impossible de
			déchiffrer ou restaurer vos données depuis une sauvegarde Cloud. Copiez-la et conservez-la
			dans votre gestionnaire de mots de passe.
		</p>
	</div>

	<div class="key-container">
		<div class="key-status-text">
			<span class="key-badge">Clé maîtresse active</span>
			<span class="key-subtext">32 octets (AES-256-GCM) • Masquée pour sécurité</span>
		</div>
		<div class="key-actions">
			<button type="button" class="btn btn-secondary" onclick={copyKeyToClipboard}>
				{keyCopied ? 'Clé copiée dans le presse-papier !' : 'Copier la clé de déchiffrement'}
			</button>
			<form
				method="POST"
				action="?/rotateKey"
				use:enhance={({ cancel }) => {
					if (
						!confirm(
							'Voulez-vous vraiment recycler la clé de chiffrement ?\n\nLes futures sauvegardes utiliseront cette nouvelle clé. Pensez à immédiatement copier la nouvelle clé.'
						)
					) {
						cancel();
						return;
					}
					isRotatingKey = true;
					return async ({ update }) => {
						isRotatingKey = false;
						await update();
					};
				}}
			>
				<button type="submit" class="btn btn-danger-outline" disabled={isRotatingKey}>
					{isRotatingKey ? 'Génération...' : 'Recycler la clé'}
				</button>
			</form>
		</div>
	</div>
</div>

<style>
	.card {
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.card-header h2 {
		margin: 0 0 4px 0;
		font-size: 1.2rem;
		font-weight: 600;
		color: #0f172a;
	}

	.card-header p {
		margin: 0;
		font-size: 0.88rem;
		color: #64748b;
	}

	.security-card {
		border-left: 4px solid #0284c7;
	}

	.security-warning {
		background: #f0f9ff;
		border: 1px solid #bae6fd;
		border-radius: 8px;
		padding: 14px 18px;
	}

	.security-warning strong {
		display: block;
		font-size: 0.9rem;
		color: #0369a1;
		margin-bottom: 4px;
	}

	.security-warning p {
		margin: 0;
		font-size: 0.84rem;
		color: #075985;
		line-height: 1.45;
	}

	.key-container {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 16px 20px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.key-status-text {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.key-badge {
		font-size: 0.82rem;
		font-weight: 700;
		color: #0369a1;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.key-subtext {
		font-size: 0.85rem;
		color: #64748b;
	}

	.key-actions {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-family: inherit;
		font-size: 0.875rem;
		font-weight: 600;
		padding: 9px 16px;
		border-radius: 6px;
		cursor: pointer;
		text-decoration: none;
		transition: all 0.15s ease;
		border: 1px solid transparent;
		white-space: nowrap;
	}

	.btn-secondary {
		background: #ffffff;
		color: #334155;
		border-color: #cbd5e1;
	}

	.btn-secondary:hover:not(:disabled) {
		background: #f8fafc;
	}

	.btn-danger-outline {
		background: #ffffff;
		color: #dc2626;
		border: 1px solid #fca5a5;
	}

	.btn-danger-outline:hover:not(:disabled) {
		background: #fef2f2;
	}

	.btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
