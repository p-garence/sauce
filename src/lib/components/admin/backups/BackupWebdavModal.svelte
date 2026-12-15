<script lang="ts">
	/**
	 * @component BackupWebdavModal
	 * @domain admin/backups
	 * @description Modale de création et modification d'une destination Cloud WebDAV.
	 */

	import { enhance } from '$app/forms';
	import type { BackupConfigItem } from './types';

	interface Props {
		open: boolean;
		mode: 'create' | 'edit';
		config: BackupConfigItem | null;
		onClose: () => void;
	}

	let { open, mode, config, onClose }: Props = $props();

	let isSaving = $state(false);
	let editingId = $state('');
	let formName = $state('Sauvegarde Cloud');
	let formWebdavUrl = $state('');
	let formWebdavUsername = $state('');
	let formWebdavPassword = $state('');
	let formHasPassword = $state(false);
	let formFrequency = $state<'daily' | 'weekly' | 'manual'>('daily');
	let formRetentionCount = $state(7);
	let formChunkSizeMb = $state(10);
	let formEnabled = $state(true);

	$effect(() => {
		if (!open) return;
		if (mode === 'edit' && config) {
			editingId = config.id;
			formName = config.name;
			formWebdavUrl = config.webdavUrl;
			formWebdavUsername = config.webdavUsername;
			formWebdavPassword = '';
			formHasPassword = config.hasPassword;
			formFrequency = config.frequency;
			formRetentionCount = config.retentionCount;
			formChunkSizeMb = config.chunkSizeMb;
			formEnabled = config.enabled;
		} else {
			editingId = '';
			formName = 'Sauvegarde Cloud';
			formWebdavUrl = '';
			formWebdavUsername = '';
			formWebdavPassword = '';
			formHasPassword = false;
			formFrequency = 'daily';
			formRetentionCount = 7;
			formChunkSizeMb = 10;
			formEnabled = true;
		}
	});
</script>

{#if open}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={onClose}
		onkeydown={(e) => e.key === 'Escape' && onClose()}
	>
		<div
			class="modal-content"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
		>
			<div class="modal-header">
				<h2>
					{mode === 'create' ? 'Créer une configuration Cloud' : 'Modifier la configuration'}
				</h2>
				<button type="button" class="modal-close-btn" onclick={onClose}>✕</button>
			</div>

			<form
				method="POST"
				action="?/saveConfig"
				use:enhance={() => {
					isSaving = true;
					return async ({ update }) => {
						isSaving = false;
						await update();
					};
				}}
				class="modal-form"
			>
				<input type="hidden" name="id" value={editingId} />

				<div class="form-group">
					<label for="cfg_name">Nom de la configuration</label>
					<input
						type="text"
						id="cfg_name"
						name="name"
						placeholder="Ex: Mon Nextcloud personnel, Sauvegarde kDrive..."
						bind:value={formName}
						required
						class="input"
					/>
				</div>

				<input type="hidden" name="enabled" value={formEnabled ? 'true' : 'false'} />

				<div class="form-group">
					<label for="cfg_url">URL du dossier Cloud WebDAV</label>
					<input
						type="url"
						id="cfg_url"
						name="webdavUrl"
						placeholder="https://nuage.exemple.com/remote.php/dav/files/user/sauvegardes/"
						bind:value={formWebdavUrl}
						required
						class="input"
					/>
					<span class="field-hint">
						Le dossier parent distant doit être préalablement créé sur votre serveur Cloud.
					</span>
				</div>

				<div class="form-grid">
					<div class="form-group">
						<label for="cfg_user">Nom d'utilisateur Cloud</label>
						<input
							type="text"
							id="cfg_user"
							name="webdavUsername"
							placeholder="admin ou castagne"
							bind:value={formWebdavUsername}
							required
							class="input"
						/>
					</div>

					<div class="form-group">
						<label for="cfg_pass">Mot de passe ou Jeton d'application</label>
						<input
							type="password"
							id="cfg_pass"
							name="webdavPassword"
							placeholder={formHasPassword
								? '•••••••••••• (inchangé)'
								: 'Mot de passe ou App Token'}
							bind:value={formWebdavPassword}
							class="input"
						/>
					</div>

					<div class="form-group">
						<label for="cfg_freq">Fréquence de sauvegarde</label>
						<select id="cfg_freq" name="frequency" bind:value={formFrequency} class="select">
							<option value="daily">Quotidienne (toutes les 24h)</option>
							<option value="weekly">Hebdomadaire (tous les 7 jours)</option>
							<option value="manual">Manuelle uniquement</option>
						</select>
					</div>

					<div class="form-group">
						<label for="cfg_ret">Nombre de sauvegardes conservées (Rétention)</label>
						<input
							type="number"
							id="cfg_ret"
							name="retentionCount"
							min="1"
							max="365"
							bind:value={formRetentionCount}
							class="input"
						/>
					</div>

					<div class="form-group full-width">
						<label for="cfg_chunk">Découpage en fragments (Solution anti-rejet Nginx 413)</label>
						<select id="cfg_chunk" name="chunkSizeMb" bind:value={formChunkSizeMb} class="select">
							<option value={5}>Fragments de 5 Mo (Recommandé si Nginx est très restrictif)</option>
							<option value={10}>Fragments de 10 Mo (Standard sécurisé)</option>
							<option value={25}>Fragments de 25 Mo</option>
							<option value={50}>Fragments de 50 Mo</option>
							<option value={100}>Fragments de 100 Mo</option>
							<option value={0}
								>Archive unique sans découpage (Nécessite client_max_body_size élevé)</option
							>
						</select>
						<span class="field-hint">
							Si le serveur Nginx rejette l'envoi avec l'erreur HTTP 413, sélectionnez 5 Mo ou 10
							Mo.
						</span>
					</div>
				</div>

				<div class="modal-actions">
					<button type="button" class="btn btn-secondary" onclick={onClose}> Annuler </button>
					<button type="submit" class="btn btn-primary" disabled={isSaving}>
						{isSaving ? 'Enregistrement...' : 'Enregistrer la configuration'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(15, 23, 42, 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		z-index: 1000;
	}

	.modal-content {
		background: #ffffff;
		border-radius: 12px;
		max-width: 600px;
		width: 100%;
		max-height: 90vh;
		overflow-y: auto;
		padding: 24px;
		box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.2);
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		border-bottom: 1px solid #e2e8f0;
		padding-bottom: 12px;
	}

	.modal-header h2 {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 700;
		color: #0f172a;
	}

	.modal-close-btn {
		background: none;
		border: none;
		font-size: 1.25rem;
		color: #64748b;
		cursor: pointer;
		padding: 4px 8px;
		border-radius: 4px;
	}

	.modal-close-btn:hover {
		background: #f1f5f9;
		color: #0f172a;
	}

	.modal-form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.form-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 14px;
	}

	@media (max-width: 600px) {
		.form-grid {
			grid-template-columns: 1fr;
		}
	}

	.full-width {
		grid-column: 1 / -1;
	}

	.form-group {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.form-group label {
		font-size: 0.84rem;
		font-weight: 600;
		color: #334155;
	}

	.input,
	.select {
		font-family: inherit;
		font-size: 0.875rem;
		padding: 9px 12px;
		border: 1px solid #cbd5e1;
		border-radius: 6px;
		background: #ffffff;
		color: #0f172a;
	}

	.input:focus,
	.select:focus {
		outline: none;
		border-color: #0f172a;
		box-shadow: 0 0 0 1px #0f172a;
	}

	.field-hint {
		font-size: 0.76rem;
		color: #64748b;
	}

	.modal-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
		margin-top: 8px;
		border-top: 1px solid #e2e8f0;
		padding-top: 16px;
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

	.btn-primary {
		background: #0f172a;
		color: #ffffff;
		border-color: #0f172a;
	}

	.btn-primary:hover:not(:disabled) {
		background: #1e293b;
	}

	.btn-secondary {
		background: #ffffff;
		color: #334155;
		border-color: #cbd5e1;
	}

	.btn-secondary:hover:not(:disabled) {
		background: #f8fafc;
	}

	.btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
