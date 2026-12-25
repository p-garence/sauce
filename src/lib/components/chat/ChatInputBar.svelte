<script lang="ts">
	/* eslint-disable svelte/no-dom-manipulating */
	/**
	 * @component ChatInputBar
	 * @domain chat
	 * @description Zone de saisie principale du chat (champ riche, mentions, émojis, pièces jointes et déclencheur vocal).
	 *
	 * @responsibilities
	 * - Afficher le bandeau d'aperçu de la pièce jointe ou du vocal prêt à l'envoi.
	 * - Proposer le champ texte riche avec auto-complétion des mentions et émojis.
	 * - Gérer l'envoi multipart (`?/sendMessage`) et réinitialiser l'état local.
	 */

	import { enhance } from '$app/forms';
	import { formatBytes } from '#lib/utils/format.ts';
	import { encryptChatMessage } from '#lib/client/utils/chatEncryption.ts';
	import type { EmojiItem, Message } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import MentionSuggestions from '#lib/components/ui/MentionSuggestions.svelte';
	import VoiceMessagePlayer from '#lib/components/chat/VoiceMessagePlayer.svelte';
	import { t } from '#lib/i18n/index.ts';

	type ChatMessage = Message & {
		sender?: { name: string | null; username: string | null; image: string | null } | null;
	};

	interface Props {
		/** Identifiant du chat actif */
		chatId: string;
		/** Indique si la discussion est chiffrée de bout en bout */
		isEncrypted?: boolean;
		/** Désactive l'envoi de pièces jointes et vocaux (ex: DM inter-instances texte) */
		disableAttachments?: boolean;
		/** Clé de chiffrement locale active (absente si verrouillé) */
		encryptionKey?: string | null;
		/** Fichier actuellement sélectionné pour l'envoi (bindable) */
		selectedFile?: File | null;
		/** URL de données base64 pour la prévisualisation de l'image (bindable) */
		selectedFilePreview?: string | null;
		/** URL blob locale de l'enregistrement vocal (bindable) */
		recordedAudioUrl?: string | null;
		/** Vrai si l'enregistrement vocal est actuellement actif */
		isRecording?: boolean;
		/** Callback pour basculer l'état d'enregistrement vocal */
		onToggleVoiceRecording: () => void;
		/** Callback déclenché après l'envoi réussi d'un nouveau message */
		onMessageSent?: (newMessage: ChatMessage) => void;
	}

	let {
		chatId,
		isEncrypted = false,
		disableAttachments = false,
		encryptionKey = null,
		selectedFile = $bindable(null),
		selectedFilePreview = $bindable(null),
		recordedAudioUrl = $bindable(null),
		isRecording = false,
		onToggleVoiceRecording,
		onMessageSent
	}: Props = $props();

	let messageContent = $state('');
	let payloadToSubmit = $state('');
	let messageInputElement = $state<HTMLDivElement | null>(null);
	let messageFormRef = $state<HTMLFormElement | null>(null);
	let fileInputRef = $state<HTMLInputElement | null>(null);
	let mentionSuggestionsRef: MentionSuggestions | undefined = $state();
	let isSubmitting = $state(false);
	let savedSelectionRange: Range | null = null;

	let isEncryptionLocked = $derived(Boolean(isEncrypted && !encryptionKey));

	let isVoiceSelected = $derived(
		Boolean(
			selectedFile &&
			(selectedFile.type.startsWith('audio') ||
				/\.(webm|ogg|wav|mp3|m4a|aac)$/i.test(selectedFile.name))
		)
	);

	async function triggerSubmit() {
		if (isSubmitting || isEncryptionLocked || (!messageContent.trim() && !selectedFile)) return;
		if (isEncrypted) {
			if (!encryptionKey) return;
			isSubmitting = true;
			try {
				payloadToSubmit = await encryptChatMessage(messageContent.trim(), encryptionKey);
			} catch {
				isSubmitting = false;
				alert(t('chat.encryption.encryptErrorAlert'));
				return;
			}
		} else {
			payloadToSubmit = messageContent;
		}
		messageFormRef?.requestSubmit();
	}

	export function submitForm() {
		triggerSubmit();
	}

	function serializeEditorNode(node: Node): string {
		if (node.nodeType === Node.TEXT_NODE) {
			return (node.textContent || '').replace(/\u00A0/g, ' ');
		}
		if (node instanceof HTMLImageElement && node.dataset.emojiId) {
			return `:${node.dataset.emojiId}:`;
		}
		if (node.nodeName === 'BR') {
			return '';
		}
		let out = '';
		for (const child of Array.from(node.childNodes)) {
			out += serializeEditorNode(child);
		}
		return out;
	}

	function saveEditorSelection() {
		if (typeof window === 'undefined' || !messageInputElement) return;
		const sel = window.getSelection();
		if (sel && sel.rangeCount > 0) {
			const r = sel.getRangeAt(0);
			if (messageInputElement.contains(r.commonAncestorContainer)) {
				savedSelectionRange = r.cloneRange();
			}
		}
	}

	function handleRichEditorInput() {
		if (!messageInputElement) return;
		const serialized = serializeEditorNode(messageInputElement);
		messageContent = serialized;
		if (!serialized.trim() && !messageInputElement.querySelector('img')) {
			messageInputElement.innerHTML = '';
		}
		saveEditorSelection();
	}

	function handleRichEditorPaste(e: ClipboardEvent) {
		e.preventDefault();
		const text = e.clipboardData?.getData('text/plain') || '';
		if (!text) return;
		document.execCommand('insertText', false, text);
		handleRichEditorInput();
	}

	function insertEmoji(emoji: EmojiItem) {
		if (!messageInputElement) return;
		messageInputElement.focus();

		const img = document.createElement('img');
		img.src = emoji.url;
		img.alt = `:${emoji.name}:`;
		img.title = `:${emoji.name}:`;
		img.dataset.emojiId = emoji.id;
		img.className = 'inline-input-emoji';
		img.draggable = false;

		const spaceNode = document.createTextNode('\u00A0');
		const sel = window.getSelection();
		let range: Range | null = null;

		if (
			savedSelectionRange &&
			messageInputElement.contains(savedSelectionRange.commonAncestorContainer)
		) {
			range = savedSelectionRange.cloneRange();
		} else if (
			sel &&
			sel.rangeCount > 0 &&
			messageInputElement.contains(sel.getRangeAt(0).commonAncestorContainer)
		) {
			range = sel.getRangeAt(0);
		}

		if (range) {
			range.deleteContents();
			range.insertNode(spaceNode);
			range.insertNode(img);
			range.setStartAfter(spaceNode);
			range.collapse(true);
			if (sel) {
				sel.removeAllRanges();
				sel.addRange(range);
			}
			savedSelectionRange = range.cloneRange();
		} else {
			messageInputElement.appendChild(img);
			messageInputElement.appendChild(spaceNode);
			const newRange = document.createRange();
			newRange.setStartAfter(spaceNode);
			newRange.collapse(true);
			if (sel) {
				sel.removeAllRanges();
				sel.addRange(newRange);
			}
			savedSelectionRange = newRange.cloneRange();
		}

		handleRichEditorInput();
	}

	function handleFileSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		const file = target.files?.[0];
		if (!file) return;

		selectedFile = file;
		if (file.type.startsWith('image/')) {
			const reader = new FileReader();
			reader.onload = (ev) => {
				selectedFilePreview = ev.target?.result as string;
			};
			reader.readAsDataURL(file);
		} else {
			selectedFilePreview = null;
		}
	}

	function clearSelectedFile() {
		selectedFile = null;
		selectedFilePreview = null;
		if (recordedAudioUrl) {
			URL.revokeObjectURL(recordedAudioUrl);
			recordedAudioUrl = null;
		}
		if (fileInputRef) {
			fileInputRef.value = '';
		}
	}
</script>

<div class="chat-input-area">
	<!-- Bandeau d'aperçu du fichier ou vocal prêt à l'envoi -->
	{#if selectedFile && !isRecording}
		<div class={['file-preview-strip', { 'is-voice': isVoiceSelected }]}>
			{#if isVoiceSelected && recordedAudioUrl}
				<VoiceMessagePlayer
					src={recordedAudioUrl}
					isSent={false}
					name={t('chat.input.voicePreviewName')}
				/>
			{:else if selectedFilePreview}
				<img src={selectedFilePreview} alt={t('chat.input.previewAlt')} class="strip-thumb" />
			{:else}
				<div class="strip-icon">
					<Icon name={isVoiceSelected ? 'action.mic' : 'action.attachment'} size={18} />
				</div>
			{/if}
			{#if !isVoiceSelected}
				<div class="strip-details">
					<span class="strip-filename">{selectedFile.name}</span>
					<span class="strip-filesize">{formatBytes(selectedFile.size)}</span>
				</div>
			{/if}
			<button
				type="button"
				class="strip-remove-btn"
				onclick={clearSelectedFile}
				title={t('chat.input.cancelAttachmentTitle')}
				disabled={isSubmitting}
				aria-label={t('chat.input.removeAttachmentAria')}
			>
				✕
			</button>
		</div>
	{/if}

	<div class="chat-toolbar">
		{#if !isEncrypted && !disableAttachments}
			<button
				type="button"
				class="toolbar-tool-btn"
				title={t('chat.input.attachFileTitle')}
				onclick={() => fileInputRef?.click()}
				disabled={isSubmitting || isRecording}
				aria-label={t('chat.input.attachFileAria')}
			>
				<Icon name="action.attachment" size={18} />
			</button>
		{/if}
		<EmojiButton
			onSelect={insertEmoji}
			disabled={isSubmitting || isRecording || isEncryptionLocked}
			variant="toolbar"
			align="left"
		/>
		{#if !isEncrypted && !disableAttachments}
			<button
				type="button"
				class={['toolbar-tool-btn mic-btn', { 'recording-active': isRecording }]}
				title={isRecording ? t('chat.input.stopRecordingTitle') : t('chat.input.recordVoiceTitle')}
				onclick={onToggleVoiceRecording}
				disabled={isSubmitting}
				aria-label={t('chat.input.recordVoiceTitle')}
			>
				<Icon name="action.mic" size={18} />
			</button>
		{/if}
	</div>

	<form
		bind:this={messageFormRef}
		method="POST"
		action="?/sendMessage"
		class="message-form"
		enctype="multipart/form-data"
		{@attach enhance(({ formData, cancel }) => {
			if (isEncrypted && !payloadToSubmit) {
				cancel();
				triggerSubmit();
				return;
			}
			isSubmitting = true;
			formData.set('content', isEncrypted ? payloadToSubmit : messageContent);
			if (selectedFile && !isEncrypted) {
				formData.set('file', selectedFile);
			}
			return async ({ result, update }) => {
				if (result.type === 'success' && result.data?.newMessage && onMessageSent) {
					onMessageSent(result.data.newMessage as ChatMessage);
					clearSelectedFile();
				} else if (result.type === 'success' && result.data?.error) {
					alert(result.data.error);
				} else if (result.type === 'failure' && result.data?.error) {
					alert(result.data.error);
				}
				await update({ reset: true });
				messageContent = '';
				payloadToSubmit = '';
				if (messageInputElement) {
					messageInputElement.innerHTML = '';
				}
				savedSelectionRange = null;
				isSubmitting = false;
			};
		})}
	>
		<input
			type="file"
			bind:this={fileInputRef}
			onchange={handleFileSelect}
			class="sr-only"
			tabindex="-1"
		/>
		<input type="hidden" name="content" value={payloadToSubmit || messageContent} />
		<div class={['input-wrapper', { locked: isEncryptionLocked }]}>
			{#if !isEncrypted}
				<MentionSuggestions
					bind:this={mentionSuggestionsRef}
					bind:value={messageContent}
					inputElement={messageInputElement}
					{chatId}
				/>
			{/if}
			<div
				bind:this={messageInputElement}
				class={['rich-chat-input', { locked: isEncryptionLocked }]}
				contenteditable={isSubmitting || isEncryptionLocked ? 'false' : 'true'}
				role="textbox"
				tabindex={isSubmitting || isEncryptionLocked ? -1 : 0}
				aria-disabled={isSubmitting || isEncryptionLocked}
				aria-multiline="false"
				data-placeholder={isEncryptionLocked
					? t('chat.room.lockedInputPlaceholder')
					: selectedFile
						? t('chat.input.optionalMessagePlaceholder')
						: t('chat.input.writeMessagePlaceholder')}
				oninput={handleRichEditorInput}
				onkeyup={saveEditorSelection}
				onmouseup={saveEditorSelection}
				onpaste={handleRichEditorPaste}
				onkeydown={(e) => {
					if (isEncryptionLocked) {
						e.preventDefault();
						return;
					}
					if (!isEncrypted && mentionSuggestionsRef?.handleKeydown(e)) return;
					if (e.key === 'Enter' && !e.shiftKey) {
						e.preventDefault();
						triggerSubmit();
					}
				}}
			></div>
		</div>
		<button
			type="submit"
			onclick={(e) => {
				e.preventDefault();
				triggerSubmit();
			}}
			disabled={isSubmitting || isEncryptionLocked || (!messageContent.trim() && !selectedFile)}
		>
			{t('chat.room.send')}
		</button>
	</form>
</div>

<style>
	.chat-input-area {
		display: flex;
		flex-direction: column;
		background: var(--bg-surface);
		border-top: 1px solid var(--border-subtle);
		flex-shrink: 0;
	}

	.chat-toolbar {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 16px 0 16px;
	}

	.toolbar-tool-btn {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: none;
		background: transparent;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: all 0.15s ease;
		padding: 0;
	}

	.toolbar-tool-btn:hover:not(:disabled) {
		background: var(--bg-subtle);
		color: var(--text-primary);
	}

	.toolbar-tool-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.mic-btn.recording-active {
		background: var(--danger-soft);
		color: var(--danger);
		animation: pulse-mic 1.2s infinite ease-in-out;
	}

	@keyframes pulse-mic {
		0%,
		100% {
			transform: scale(1);
		}
		50% {
			transform: scale(1.1);
		}
	}

	.file-preview-strip {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px;
		background: var(--bg-page);
		border-bottom: 1px solid var(--border-subtle);
	}

	.file-preview-strip.is-voice {
		background: var(--success-soft);
		border-bottom-color: #dcfce7;
	}

	.strip-thumb {
		width: 36px;
		height: 36px;
		border-radius: var(--radius-sm);
		object-fit: cover;
		flex-shrink: 0;
		border: 1px solid var(--border-default);
	}

	.strip-icon {
		width: 36px;
		height: 36px;
		border-radius: var(--radius-sm);
		background: var(--bg-hover);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-secondary);
		flex-shrink: 0;
	}

	.strip-details {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}

	.strip-filename {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-heading);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.strip-filesize {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.strip-remove-btn {
		background: none;
		border: none;
		color: var(--text-faint);
		font-size: 1rem;
		cursor: pointer;
		padding: 4px 8px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.strip-remove-btn:hover {
		color: var(--danger);
	}

	.message-form {
		display: flex;
		align-items: flex-end;
		gap: 8px;
		padding: 8px 16px 12px 16px;
	}

	.input-wrapper {
		flex: 1;
		position: relative;
		display: flex;
		min-width: 0;
	}

	.input-wrapper.locked {
		cursor: not-allowed;
	}

	.rich-chat-input {
		width: 100%;
		min-height: 44px;
		max-height: 110px;
		overflow-y: auto;
		padding: 10px 16px;
		border: 1px solid var(--border-default);
		border-radius: 24px;
		outline: none;
		font-size: 0.95rem;
		line-height: 1.4;
		background: var(--bg-surface);
		color: var(--text-heading);
		box-sizing: border-box;
		word-break: break-word;
		white-space: pre-wrap;
	}

	.rich-chat-input:focus:not(.locked) {
		border-color: var(--accent);
	}

	.rich-chat-input.locked {
		background: var(--bg-page);
		color: var(--text-faint);
		pointer-events: none;
		user-select: none;
		cursor: not-allowed;
	}

	.rich-chat-input:empty::before {
		content: attr(data-placeholder);
		color: var(--text-faint);
		pointer-events: none;
	}

	:global(.inline-input-emoji) {
		width: 1.4em;
		height: 1.4em;
		vertical-align: -0.3em;
		object-fit: contain;
		display: inline-block;
		margin: 0 2px;
		user-select: all;
	}

	.message-form button {
		background: var(--accent);
		color: var(--text-on-accent);
		border: none;
		padding: 0 20px;
		border-radius: 24px;
		font-weight: bold;
		cursor: pointer;
		height: 44px;
		transition: background 0.15s ease;
	}

	.message-form button:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.message-form button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
