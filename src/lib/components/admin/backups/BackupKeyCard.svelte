<script lang="ts">
	/**
	 * @component BackupKeyCard
	 * @domain admin/backups
	 * @description Carte de gestion de la clé maîtresse AES-256 (copie et rotation).
	 */

	import { enhance } from '$app/forms';
	import { t } from '#lib/i18n/index.ts';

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
			<h2>{t('admin.backups.key.title')}</h2>
			<p>
				{t('admin.backups.key.desc')}
			</p>
		</div>
	</div>

	<div class="security-warning">
		<strong>{t('admin.backups.key.warningTitle')}</strong>
		<p>
			{t('admin.backups.key.warningDesc')}
		</p>
	</div>

	<div class="key-container">
		<div class="key-status-text">
			<span class="key-badge">{t('admin.backups.key.statusBadge')}</span>
			<span class="key-subtext">{t('admin.backups.key.statusSubtext')}</span>
		</div>
		<div class="key-actions">
			<button type="button" class="btn btn-secondary" onclick={copyKeyToClipboard}>
				{keyCopied ? t('admin.backups.key.copied') : t('admin.backups.key.copyButton')}
			</button>
			<form
				method="POST"
				action="?/rotateKey"
				{@attach enhance(({ cancel }) => {
					if (!confirm(t('admin.backups.key.rotateConfirm'))) {
						cancel();
						return;
					}
					isRotatingKey = true;
					return async ({ update }) => {
						isRotatingKey = false;
						await update();
					};
				})}
			>
				<button type="submit" class="btn btn-danger-outline" disabled={isRotatingKey}>
					{isRotatingKey ? t('admin.backups.key.rotating') : t('admin.backups.key.rotateButton')}
				</button>
			</form>
		</div>
	</div>
</div>

<style>
	.card {
		padding: 24px;
		gap: 20px;
	}

	.security-card {
		border-left: 4px solid var(--accent-hover);
	}

	.security-warning {
		background: var(--accent-soft);
		border: 1px solid var(--accent-border);
		border-radius: var(--radius-sm);
		padding: 14px 18px;
	}

	.security-warning strong {
		display: block;
		font-size: 0.9rem;
		color: var(--accent-text);
		margin-bottom: 4px;
	}

	.security-warning p {
		margin: 0;
		font-size: 0.84rem;
		color: #075985;
		line-height: 1.45;
	}

	.key-container {
		background: var(--bg-subtle);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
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
		color: var(--accent-text);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.key-subtext {
		font-size: 0.85rem;
		color: var(--text-muted);
	}

	.key-actions {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.btn-danger-outline {
		background: var(--bg-surface);
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
	}

	.btn-danger-outline:hover:not(:disabled) {
		background: var(--danger-soft);
	}
</style>
