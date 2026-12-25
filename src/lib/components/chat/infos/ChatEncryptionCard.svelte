<script lang="ts">
	/**
	 * @component ChatEncryptionCard
	 * @domain chat
	 * @description Gestion de la clé de chiffrement de bout en bout (Zero-Knowledge localStorage).
	 *
	 * @responsibilities
	 * - Permettre d'ajouter (coller) la clé de déchiffrement sur l'appareil.
	 * - Permettre de copier la clé active (masquée par défaut) pour la transmettre hors bande.
	 * - Permettre de supprimer la clé de cet appareil (`localStorage`) en un clic.
	 * - Permettre de générer une nouvelle clé de chiffrement localement sans supprimer les messages des autres participants.
	 */

	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/ui/Icon.svelte';
	import {
		getStoredChatKey,
		setStoredChatKey,
		removeStoredChatKey,
		generateSecureChatKey,
		isValidChatKeyFormat
	} from '#lib/client/utils/chatEncryption.ts';

	interface Props {
		/** Identifiant de la conversation */
		chatId: string;
		/** Indique si cette conversation est chiffrée */
		isEncrypted: boolean;
	}

	let { chatId, isEncrypted }: Props = $props();

	let currentKey = $state<string | null>(
		typeof window !== 'undefined' && untrack(() => isEncrypted)
			? getStoredChatKey(untrack(() => chatId))
			: null
	);
	let keyInput = $state('');
	let showKey = $state(false);
	let keyCopied = $state(false);
	let keyJustAdded = $state(false);
	let errorMessage = $state('');
	let successMessage = $state('');

	$effect(() => {
		const id = chatId;
		const enc = isEncrypted;
		untrack(() => {
			if (enc) {
				currentKey = getStoredChatKey(id);
			} else {
				currentKey = null;
			}
		});
	});

	function handleAddKey(e: SubmitEvent) {
		e.preventDefault();
		errorMessage = '';
		successMessage = '';
		keyJustAdded = false;

		const cleaned = keyInput.trim();
		if (!isValidChatKeyFormat(cleaned)) {
			errorMessage =
				'Clé invalide. Veuillez coller la clé complète de 64 caractères transmise par votre correspondant.';
			return;
		}

		if (setStoredChatKey(chatId, cleaned)) {
			currentKey = cleaned.toLowerCase();
			keyInput = '';
			keyJustAdded = true;
			successMessage = 'Clé enregistrée sur cet appareil. Les messages sont maintenant déchiffrés.';
		} else {
			errorMessage = "Impossible d'enregistrer la clé dans le stockage local.";
		}
	}

	async function handleCopyKey() {
		if (!currentKey) return;
		try {
			await navigator.clipboard.writeText(currentKey);
			keyCopied = true;
			setTimeout(() => {
				keyCopied = false;
			}, 2500);
		} catch {
			errorMessage = 'Impossible de copier automatiquement la clé.';
		}
	}

	function handleDeleteLocalKey() {
		if (
			!confirm(
				'Voulez-vous supprimer la clé de déchiffrement de cet appareil ?\n\nVous ne pourrez plus lire ni envoyer de messages tant que vous ne la ressaisirez pas.'
			)
		) {
			return;
		}
		removeStoredChatKey(chatId);
		currentKey = null;
		showKey = false;
		keyJustAdded = false;
		successMessage = 'Clé supprimée de cet appareil.';
		errorMessage = '';
	}

	function handleGenerateNewKey() {
		if (
			!confirm(
				'Voulez-vous vraiment générer une nouvelle clé de chiffrement ?\n\n• Les anciens messages chiffrés avec la clé précédente ne pourront plus être lus avec cette nouvelle clé.\n• Vous devrez transmettre cette nouvelle clé à votre correspondant pour vos prochains échanges.'
			)
		) {
			return;
		}
		const newKey = generateSecureChatKey();
		if (setStoredChatKey(chatId, newKey)) {
			currentKey = newKey;
			showKey = false;
			keyJustAdded = true;
			errorMessage = '';
			successMessage =
				'Nouvelle clé générée sur cet appareil. Copiez-la et transmettez-la à votre correspondant.';
		} else {
			errorMessage = "Impossible d'enregistrer la nouvelle clé dans le stockage local.";
		}
	}
</script>

{#if isEncrypted}
	<section class="encryption-card">
		<div class="card-header">
			<div class="header-icon">
				<Icon name="status.lock" size={20} />
			</div>
			<div class="header-titles">
				<h3>Chiffrement de bout en bout</h3>
				<p>
					Les messages sont chiffrés localement sur votre appareil (AES-256-GCM). Le serveur ne
					détient jamais la clé.
				</p>
			</div>
		</div>

		{#if errorMessage}
			<div class="alert alert-error">{errorMessage}</div>
		{/if}
		{#if successMessage}
			<div class="alert alert-success">
				<span>{successMessage}</span>
				{#if keyJustAdded}
					<a href={resolve(`chat/${chatId}`)} class="btn-return-chat">Retourner à la discussion</a>
				{/if}
			</div>
		{/if}

		{#if currentKey}
			<div class="key-active-box">
				<div class="key-status-row">
					<span class="status-dot active"></span>
					<span class="status-text">Clé enregistrée sur cet appareil</span>
				</div>

				<div class="secret-key-display">
					<code class="key-code">
						{showKey
							? currentKey
							: '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'}
					</code>
					<button
						type="button"
						class="btn-icon-small"
						onclick={() => (showKey = !showKey)}
						title={showKey ? 'Masquer la clé' : 'Afficher la clé'}
					>
						<Icon name="status.visibility" size={16} />
					</button>
				</div>

				<p class="key-help">
					Copiez et transmettez cette clé à votre correspondant via un canal externe sécurisé pour
					qu'il puisse lire vos messages.
				</p>

				<div class="key-actions">
					<button type="button" class="btn-copy" onclick={handleCopyKey}>
						<Icon name={keyCopied ? 'action.check' : 'action.copy_link'} size={16} />
						<span>{keyCopied ? 'Clé copiée !' : 'Copier la clé'}</span>
					</button>

					<button type="button" class="btn-remove-key" onclick={handleDeleteLocalKey}>
						<Icon name="action.delete" size={16} />
						<span>Supprimer la clé de cet appareil</span>
					</button>
				</div>
			</div>
		{:else}
			<form class="key-missing-box" onsubmit={handleAddKey}>
				<div class="key-status-row">
					<span class="status-dot missing"></span>
					<span class="status-text">Clé absente sur cet appareil</span>
				</div>

				<p class="key-help">
					Collez ci-dessous la clé secrète transmise par votre correspondant pour déchiffrer cette
					conversation.
				</p>

				<div class="key-input-row">
					<input
						type="text"
						bind:value={keyInput}
						placeholder="Coller la clé de déchiffrement (64 caractères)..."
						class="key-input"
						required
						autocomplete="off"
						spellcheck="false"
					/>
					<button type="submit" class="btn-add-key" disabled={!keyInput.trim()}>
						Ajouter la clé
					</button>
				</div>
			</form>
		{/if}

		<div class="reset-section">
			<div class="reset-info">
				<strong>Clé compromise ou perdue ?</strong>
				<span>
					Générer une nouvelle clé remplacera la clé sur votre appareil. Les messages précédents
					(chiffrés avec l'ancienne clé) ne pourront plus être déchiffrés avec cette nouvelle clé.
				</span>
			</div>

			<button type="button" class="btn-reset" onclick={handleGenerateNewKey}>
				Générer une nouvelle clé
			</button>
		</div>
	</section>
{/if}

<style>
	.encryption-card {
		background: var(--bg-page);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		width: 100%;
		box-sizing: border-box;
	}

	.card-header {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.header-icon {
		width: 38px;
		height: 38px;
		border-radius: 10px;
		background: var(--success-soft);
		color: var(--success-text);
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.header-titles h3 {
		margin: 0 0 4px 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.header-titles p {
		margin: 0;
		font-size: 0.84rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.alert {
		padding: 10px 12px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
		font-weight: 600;
	}

	.alert-error {
		background: var(--danger-soft);
		color: var(--danger-text);
		border: 1px solid var(--danger-border);
	}

	.alert-success {
		background: var(--success-soft);
		color: var(--success-text);
		border: 1px solid var(--success-border);
		display: flex;
		flex-direction: column;
		gap: 8px;
		align-items: flex-start;
	}

	.btn-return-chat {
		display: inline-flex;
		align-items: center;
		padding: 6px 12px;
		background: var(--success);
		color: var(--text-on-accent);
		border-radius: var(--radius-sm);
		text-decoration: none;
		font-size: 0.82rem;
		font-weight: 700;
	}

	.btn-return-chat:hover {
		background: var(--success-hover);
	}

	.key-active-box,
	.key-missing-box {
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.key-status-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.status-dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
	}

	.status-dot.active {
		background: var(--success);
	}

	.status-dot.missing {
		background: var(--warning);
	}

	.status-text {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--text-heading);
	}

	.secret-key-display {
		display: flex;
		align-items: center;
		gap: 8px;
		background: var(--bg-subtle);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		padding: 8px 10px;
	}

	.key-code {
		flex: 1;
		font-family: monospace;
		font-size: 0.82rem;
		color: var(--text-primary);
		word-break: break-all;
	}

	.btn-icon-small {
		background: none;
		border: none;
		color: var(--text-secondary);
		cursor: pointer;
		padding: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-sm);
	}

	.btn-icon-small:hover {
		background: var(--bg-hover);
		color: var(--text-primary);
	}

	.key-help {
		margin: 0;
		font-size: 0.82rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.key-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 4px;
	}

	.btn-copy {
		flex: 1;
		min-width: 150px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: 10px 14px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-md);
		font-weight: 600;
		font-size: 0.88rem;
		cursor: pointer;
		transition: background 0.15s;
	}

	.btn-copy:hover {
		background: var(--accent-hover);
	}

	.btn-remove-key {
		flex: 1;
		min-width: 190px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: 10px 14px;
		background: var(--bg-surface);
		color: var(--danger-hover);
		border: 1px solid var(--danger-border);
		border-radius: var(--radius-md);
		font-weight: 600;
		font-size: 0.88rem;
		cursor: pointer;
		transition: all 0.15s;
	}

	.btn-remove-key:hover {
		background: var(--danger-soft);
		border-color: var(--danger);
	}

	.key-input-row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.key-input {
		flex: 1;
		min-width: 200px;
		padding: 10px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.9rem;
		font-family: monospace;
	}

	.btn-add-key {
		padding: 10px 16px;
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-md);
		font-weight: 700;
		font-size: 0.88rem;
		cursor: pointer;
	}

	.btn-add-key:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.reset-section {
		border-top: 1px solid var(--border-default);
		padding-top: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.reset-info {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	.reset-info strong {
		color: var(--text-secondary);
		font-size: 0.86rem;
	}

	.btn-reset {
		width: 100%;
		padding: 10px 14px;
		background: var(--bg-surface);
		color: var(--warning-text);
		border: 1px solid var(--warning-border);
		border-radius: var(--radius-md);
		font-weight: 700;
		font-size: 0.88rem;
		cursor: pointer;
		transition: all 0.15s;
	}

	.btn-reset:hover {
		background: var(--warning-soft);
		border-color: var(--warning);
	}
</style>
