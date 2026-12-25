<script lang="ts">
	/**
	 * @component ChatMessageMedia
	 * @domain chat
	 * @description Rendu des pièces jointes d'un message (image, vidéo, audio vocal ou fichier téléchargeable).
	 */

	import { formatBytes } from '#lib/utils/format.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import VoiceMessagePlayer from '#lib/components/chat/VoiceMessagePlayer.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		mediaUrl: string;
		mediaType?: string | null;
		mediaName?: string | null;
		mediaSize?: number | null;
		isSent: boolean;
		compact?: boolean;
	}

	let { mediaUrl, mediaType, mediaName, mediaSize, isSent, compact = false }: Props = $props();
</script>

{#if compact}
	<div class="message-media-container">
		{#if mediaType === 'image'}
			<img src={mediaUrl} alt={mediaName || t('chat.media.photoAlt')} class="message-media-img" />
		{:else if mediaType === 'video'}
			<video src={mediaUrl} controls playsinline class="message-media-video">
				<track kind="captions" />
			</video>
		{/if}
	</div>
{:else if mediaType === 'image'}
	<div class="message-media-container">
		<a
			href={mediaUrl}
			target="_blank"
			rel="noopener noreferrer external"
			class="message-media-link"
		>
			<img
				src={mediaUrl}
				alt={mediaName || t('chat.media.photoAlt')}
				loading="lazy"
				class="message-media-img"
			/>
		</a>
	</div>
{:else if mediaType === 'video'}
	<div class="message-media-container">
		<video src={mediaUrl} controls playsinline preload="metadata" class="message-media-video">
			<track kind="captions" />
		</video>
	</div>
{:else if mediaType === 'audio'}
	<div class="message-media-container message-voice-container">
		<VoiceMessagePlayer src={mediaUrl} {isSent} name={mediaName || t('chat.media.voiceMessage')} />
	</div>
{:else}
	<a
		href={mediaUrl}
		download={mediaName || 'fichier'}
		class={['message-file-card', { sent: isSent, received: !isSent }]}
		target="_blank"
		rel="noopener noreferrer external"
	>
		<div class="file-card-icon">
			<Icon name="action.attachment" size={20} />
		</div>
		<div class="file-card-info">
			<span class="file-name">{mediaName || t('chat.media.fileFallback')}</span>
			{#if mediaSize}
				<span class="file-size">{formatBytes(mediaSize)}</span>
			{/if}
		</div>
		<span class="file-download-badge">{t('chat.media.download')}</span>
	</a>
{/if}

<style>
	.message-media-container {
		margin-bottom: 6px;
		border-radius: var(--radius-lg);
		overflow: hidden;
		max-width: 100%;
	}

	.message-media-link {
		display: block;
		cursor: pointer;
	}

	.message-media-img {
		max-width: 100%;
		max-height: 280px;
		border-radius: var(--radius-lg);
		object-fit: cover;
		display: block;
		transition: opacity 0.15s;
	}

	.message-media-img:hover {
		opacity: 0.95;
	}

	.message-media-video {
		max-width: 100%;
		max-height: 280px;
		border-radius: var(--radius-lg);
		display: block;
		background: #000;
	}

	.message-file-card {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 12px;
		border-radius: var(--radius-lg);
		text-decoration: none;
		margin-bottom: 6px;
		transition: background-color 0.15s;
		max-width: 280px;
	}

	.message-file-card.sent {
		background: rgba(255, 255, 255, 0.2);
		color: var(--text-on-accent);
		border: 1px solid rgba(255, 255, 255, 0.3);
	}

	.message-file-card.sent:hover {
		background: rgba(255, 255, 255, 0.3);
	}

	.message-file-card.received {
		background: rgba(0, 0, 0, 0.05);
		color: var(--text-heading);
		border: 1px solid rgba(0, 0, 0, 0.1);
	}

	.message-file-card.received:hover {
		background: rgba(0, 0, 0, 0.08);
	}

	.file-card-icon {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.file-card-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}

	.file-card-info .file-name {
		font-size: 0.85rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.file-card-info .file-size {
		font-size: 0.72rem;
		opacity: 0.8;
	}

	.file-download-badge {
		font-size: 0.7rem;
		font-weight: 600;
		padding: 3px 8px;
		border-radius: 10px;
		background: rgba(255, 255, 255, 0.25);
		flex-shrink: 0;
	}

	.message-file-card.received .file-download-badge {
		background: rgba(0, 0, 0, 0.08);
	}
</style>
