<script lang="ts">
	/**
	 * @component BackupWebdavModal
	 * @domain admin/backups
	 * @description Modale de création et modification d'une destination Cloud WebDAV.
	 */

	import { enhance } from '$app/forms';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { t } from '#lib/i18n/index.ts';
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
	let formName = $state('');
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
			formName = t('admin.backups.webdavModal.defaultName');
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

<Modal
	isOpen={open}
	title={mode === 'create'
		? t('admin.backups.webdavModal.createTitle')
		: t('admin.backups.webdavModal.editTitle')}
	maxWidth="600px"
	bodyPadding="20px 24px 24px"
	onclose={onClose}
>
	<form
		method="POST"
		action="?/saveConfig"
		{@attach enhance(() => {
			isSaving = true;
			return async ({ update }) => {
				isSaving = false;
				await update();
			};
		})}
		class="modal-form"
	>
		<input type="hidden" name="id" value={editingId} />

		<div class="form-group">
			<label for="cfg_name">{t('admin.backups.webdavModal.nameLabel')}</label>
			<input
				type="text"
				id="cfg_name"
				name="name"
				placeholder={t('admin.backups.webdavModal.namePlaceholder')}
				bind:value={formName}
				required
				class="input"
			/>
		</div>

		<input type="hidden" name="enabled" value={formEnabled ? 'true' : 'false'} />

		<div class="form-group">
			<label for="cfg_url">{t('admin.backups.webdavModal.urlLabel')}</label>
			<input
				type="url"
				id="cfg_url"
				name="webdavUrl"
				placeholder={t('admin.backups.webdavModal.urlPlaceholder')}
				bind:value={formWebdavUrl}
				required
				class="input"
			/>
			<span class="field-hint">
				{t('admin.backups.webdavModal.urlHint')}
			</span>
		</div>

		<div class="form-grid">
			<div class="form-group">
				<label for="cfg_user">{t('admin.backups.webdavModal.userLabel')}</label>
				<input
					type="text"
					id="cfg_user"
					name="webdavUsername"
					placeholder={t('admin.backups.webdavModal.userPlaceholder')}
					bind:value={formWebdavUsername}
					required
					class="input"
				/>
			</div>

			<div class="form-group">
				<label for="cfg_pass">{t('admin.backups.webdavModal.passLabel')}</label>
				<input
					type="password"
					id="cfg_pass"
					name="webdavPassword"
					placeholder={formHasPassword
						? t('admin.backups.webdavModal.passUnchanged')
						: t('admin.backups.webdavModal.passPlaceholder')}
					bind:value={formWebdavPassword}
					class="input"
				/>
			</div>

			<div class="form-group">
				<label for="cfg_freq">{t('admin.backups.webdavModal.freqLabel')}</label>
				<select id="cfg_freq" name="frequency" bind:value={formFrequency} class="select">
					<option value="daily">{t('admin.backups.webdavModal.freqDaily')}</option>
					<option value="weekly">{t('admin.backups.webdavModal.freqWeekly')}</option>
					<option value="manual">{t('admin.backups.webdavModal.freqManual')}</option>
				</select>
			</div>

			<div class="form-group">
				<label for="cfg_ret">{t('admin.backups.webdavModal.retentionLabel')}</label>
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
				<label for="cfg_chunk">{t('admin.backups.webdavModal.chunkLabel')}</label>
				<select id="cfg_chunk" name="chunkSizeMb" bind:value={formChunkSizeMb} class="select">
					<option value={5}>{t('admin.backups.webdavModal.chunk5')}</option>
					<option value={10}>{t('admin.backups.webdavModal.chunk10')}</option>
					<option value={25}>{t('admin.backups.webdavModal.chunk25')}</option>
					<option value={50}>{t('admin.backups.webdavModal.chunk50')}</option>
					<option value={100}>{t('admin.backups.webdavModal.chunk100')}</option>
					<option value={0}>
						{t('admin.backups.webdavModal.chunk0')}
					</option>
				</select>
				<span class="field-hint">
					{t('admin.backups.webdavModal.chunkHint')}
				</span>
			</div>
		</div>

		<div class="modal-actions">
			<button type="button" class="btn btn-secondary" onclick={onClose}>
				{t('admin.backups.webdavModal.cancel')}
			</button>
			<button type="submit" class="btn btn-primary" disabled={isSaving}>
				{isSaving
					? t('admin.backups.webdavModal.saving')
					: t('admin.backups.webdavModal.saveButton')}
			</button>
		</div>
	</form>
</Modal>

<style>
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

	@media (max-width: 640px) {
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
		color: var(--text-secondary);
	}

	.input,
	.select {
		font-family: inherit;
		font-size: 0.875rem;
		padding: 9px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg-surface);
		color: var(--text-primary);
	}

	.input:focus,
	.select:focus {
		outline: none;
		border-color: var(--bg-inverted);
		box-shadow: var(--shadow-focus);
	}

	.field-hint {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.modal-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
		margin-top: 8px;
		border-top: 1px solid var(--border-default);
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
		border-radius: var(--radius-sm);
		cursor: pointer;
		text-decoration: none;
		transition: all 0.15s ease;
		border: 1px solid transparent;
		white-space: nowrap;
	}

	.btn-primary:hover:not(:disabled) {
		background: #1e293b;
	}

	.btn-secondary:hover:not(:disabled) {
		background: var(--bg-page);
	}

	.btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
