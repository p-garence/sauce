<script lang="ts">
	/**
	 * @component ChatEncryptionBanner
	 * @domain chat
	 * @description Bandeau contextuel de chiffrement de bout en bout affiché en haut d'une conversation chiffrée.
	 *
	 * @responsibilities
	 * - Inviter le destinataire qui n'a pas encore la clé à l'ajouter dans `/infos`.
	 * - Inviter le créateur (ou les participants tant que l'interlocuteur n'a pas répondu) à copier et transmettre la clé via un canal externe sécurisé.
	 * - Permettre la copie directe de la clé en 1 clic depuis la conversation ou le masquage du rappel.
	 */

	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Identifiant de la conversation */
		chatId: string;
		/** Titre ou nom de l'interlocuteur / groupe */
		title: string;
		/** Type de conversation ('direct' | 'group') */
		chatType: string;
		/** Indique si la conversation est chiffrée */
		isEncrypted: boolean;
		/** Clé de chiffrement présente localement (ou null si absente) */
		encryptionKey: string | null;
		/** Indique si au moins un message d'un autre participant a déjà été reçu */
		hasReceivedMessages: boolean;
	}

	let { chatId, title, chatType, isEncrypted, encryptionKey, hasReceivedMessages }: Props =
		$props();

	let isDismissed = $state(false);
	let keyCopied = $state(false);
	let lastTrackedKey = $state<string | null>(untrack(() => encryptionKey));

	$effect(() => {
		const currentKey = encryptionKey;
		untrack(() => {
			if (currentKey !== lastTrackedKey) {
				lastTrackedKey = currentKey;
				isDismissed = false;
				keyCopied = false;
			}
		});
	});

	async function handleCopyKey() {
		if (!encryptionKey) return;
		try {
			await navigator.clipboard.writeText(encryptionKey);
			keyCopied = true;
			setTimeout(() => {
				keyCopied = false;
			}, 2500);
		} catch {
			// Ignorer si le presse-papiers n'est pas accessible
		}
	}
</script>

{#if isEncrypted}
	{#if !encryptionKey}
		<a href={resolve(`chat/${chatId}/infos`)} class="encrypted-missing-key-banner">
			<Icon name="status.lock" size={16} />
			<span>{t('chat.encryption.missingKeyBanner')}</span>
		</a>
	{:else if !hasReceivedMessages && !isDismissed}
		<div
			class="encrypted-share-key-banner"
			role="region"
			aria-label={t('chat.encryption.shareBannerAria')}
		>
			<div class="share-banner-main">
				<div class="share-banner-icon">
					<Icon name="status.lock" size={18} />
				</div>
				<div class="share-banner-text">
					<strong>{t('chat.encryption.shareBannerTitle')}</strong>
					<p>
						{chatType === 'group'
							? t('chat.encryption.shareBannerGroupBody')
							: t('chat.encryption.shareBannerDirectBody', { title })}
					</p>
				</div>
				<button
					type="button"
					class="btn-banner-dismiss"
					onclick={() => (isDismissed = true)}
					title={t('chat.encryption.dismissBannerTitle')}
					aria-label={t('chat.encryption.dismissBannerTitle')}
				>
					✕
				</button>
			</div>

			<div class="share-banner-actions">
				<button type="button" class="btn-banner-copy-key" onclick={handleCopyKey}>
					<Icon name={keyCopied ? 'action.check' : 'action.copy_link'} size={15} />
					<span>{keyCopied ? t('chat.encryption.keyCopied') : t('chat.encryption.copyKey')}</span>
				</button>

				<a href={resolve(`chat/${chatId}/infos`)} class="btn-banner-infos">
					<span>{t('chat.encryption.manageInInfos')}</span>
				</a>
			</div>
		</div>
	{/if}
{/if}

<style>
	.encrypted-missing-key-banner {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 10px 16px;
		background: var(--warning-soft);
		border-bottom: 1px solid var(--warning-border);
		color: var(--warning-text);
		font-size: 0.85rem;
		font-weight: 600;
		text-decoration: none;
		text-align: center;
		flex-shrink: 0;
		transition: background 0.15s ease;
	}

	.encrypted-missing-key-banner:hover {
		background: var(--warning-soft);
	}

	.encrypted-share-key-banner {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 16px;
		background: var(--success-soft);
		border-bottom: 1px solid var(--success-border);
		flex-shrink: 0;
	}

	.share-banner-main {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.share-banner-icon {
		width: 32px;
		height: 32px;
		border-radius: var(--radius-md);
		background: var(--success-soft);
		color: var(--success-text);
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		margin-top: 1px;
	}

	.share-banner-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.share-banner-text strong {
		font-size: 0.86rem;
		font-weight: 700;
		color: #14532d;
	}

	.share-banner-text p {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.35;
		color: var(--success-text);
	}

	.btn-banner-dismiss {
		background: none;
		border: none;
		color: var(--success-text);
		opacity: 0.65;
		cursor: pointer;
		padding: 2px 6px;
		font-size: 0.9rem;
		line-height: 1;
		border-radius: var(--radius-sm);
		flex-shrink: 0;
	}

	.btn-banner-dismiss:hover {
		opacity: 1;
		background: var(--success-soft);
	}

	.share-banner-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		padding-left: 42px;
		flex-wrap: wrap;
	}

	.btn-banner-copy-key {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		background: var(--success);
		color: var(--text-on-accent);
		border: none;
		border-radius: var(--radius-md);
		font-size: 0.8rem;
		font-weight: 700;
		cursor: pointer;
		transition: background 0.15s ease;
	}

	.btn-banner-copy-key:hover {
		background: var(--success-hover);
	}

	.btn-banner-infos {
		display: inline-flex;
		align-items: center;
		padding: 6px 10px;
		background: var(--bg-surface);
		color: var(--success-text);
		border: 1px solid var(--success-border);
		border-radius: var(--radius-md);
		font-size: 0.8rem;
		font-weight: 600;
		text-decoration: none;
		transition: background 0.15s ease;
	}

	.btn-banner-infos:hover {
		background: var(--success-soft);
	}

	@media (max-width: 480px) {
		.share-banner-actions {
			padding-left: 0;
		}
	}
</style>
