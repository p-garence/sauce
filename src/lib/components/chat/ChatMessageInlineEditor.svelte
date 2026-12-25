<script lang="ts">
	/**
	 * @component ChatMessageInlineEditor
	 * @domain chat
	 * @description Boîte d'édition inline d'un message de chat avec saisie riche et sélecteur d'emojis.
	 */

	import RichTextInput from '#lib/components/ui/RichTextInput.svelte';
	import EmojiButton from '#lib/components/ui/EmojiButton.svelte';
	import { t } from '#lib/i18n/index.ts';
	import type { EmojiItem } from '#lib/types/index.ts';

	interface Props {
		initialContent: string;
		hasMedia: boolean;
		isSaving: boolean;
		onCancel: () => void;
		onSave: (content: string) => void;
	}

	let { initialContent, hasMedia, isSaving, onCancel, onSave }: Props = $props();

	let editContent = $state('');
	let editRichInputRef = $state<RichTextInput | null>(null);

	$effect(() => {
		editContent = initialContent;
		setTimeout(() => {
			editRichInputRef?.focus();
		}, 30);
	});

	function insertEmojiInEdit(emoji: EmojiItem) {
		editRichInputRef?.insertEmoji(emoji);
	}
</script>

<div class="inline-edit-box">
	<RichTextInput
		bind:this={editRichInputRef}
		bind:value={editContent}
		class="edit-textarea"
		placeholder={t('chat.message.editPlaceholder')}
		onkeydown={(e) => {
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				onSave(editContent);
			} else if (e.key === 'Escape') {
				e.preventDefault();
				onCancel();
			}
		}}
	/>

	<div class="edit-toolbar">
		<div class="edit-toolbar-left">
			<EmojiButton onSelect={insertEmojiInEdit} variant="compact" align="left" />
		</div>

		<div class="edit-toolbar-right">
			<button type="button" class="btn-cancel-edit" onclick={onCancel} disabled={isSaving}>
				{t('common.actions.cancel')}
			</button>
			<button
				type="button"
				class="btn-save-edit"
				onclick={() => onSave(editContent)}
				disabled={isSaving || (!hasMedia && !editContent.trim())}
			>
				{isSaving ? t('chat.message.saving') : t('chat.infos.save')}
			</button>
		</div>
	</div>
</div>

<style>
	.inline-edit-box {
		margin-top: 6px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		background: var(--bg-surface);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 8px;
		color: var(--text-heading);
	}

	:global(.edit-textarea) {
		width: 100%;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		padding: 6px 10px;
		font-size: 0.9rem;
		line-height: 1.4;
		outline: none;
		background: var(--bg-surface);
		color: var(--text-heading);
		box-sizing: border-box;
		min-height: 44px;
		max-height: 180px;
		overflow-y: auto;
		cursor: text;
	}

	:global(.edit-textarea:focus) {
		border-color: var(--accent);
		box-shadow: var(--shadow-focus);
	}

	.edit-toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.edit-toolbar-left {
		position: relative;
	}

	.edit-toolbar-right {
		display: flex;
		gap: 6px;
	}

	.btn-cancel-edit {
		background: none;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		padding: 4px 10px;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
		transition: all 0.15s;
	}

	.btn-cancel-edit:hover:not(:disabled) {
		background: var(--bg-subtle);
		color: var(--text-heading);
	}

	.btn-save-edit {
		background: var(--accent);
		border: none;
		border-radius: var(--radius-sm);
		padding: 4px 10px;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-on-accent);
		cursor: pointer;
		transition: background 0.15s;
	}

	.btn-save-edit:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.btn-save-edit:disabled {
		background: var(--border-strong);
		cursor: not-allowed;
	}
</style>
