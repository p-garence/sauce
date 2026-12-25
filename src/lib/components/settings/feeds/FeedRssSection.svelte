<!--
  @component FeedRssSection
  @domain settings/feeds
  @description Sous-formulaire de saisie et validation des URLs de flux RSS / Atom externes.
  @responsibilities
    - Valider syntaxiquement les URLs http(s) ajoutées par l'utilisateur
    - Afficher la liste des URLs configurées avec suppression et champs cachés `rssUrls`
-->
<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		idPrefix: string;
		rssUrls: string[];
		onChange: (next: string[]) => void;
	}

	let { idPrefix, rssUrls, onChange }: Props = $props();

	let rssUrlInput = $state('');
	let rssInputError = $state('');

	function addRssUrl() {
		rssInputError = '';
		const trimmed = rssUrlInput.trim();
		if (!trimmed) return;
		try {
			const parsed = new URL(trimmed);
			if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
				rssInputError = t('settings.feeds.rssErrorProtocol');
				return;
			}
		} catch {
			rssInputError = t('settings.feeds.rssErrorInvalid');
			return;
		}

		if (!rssUrls.includes(trimmed)) {
			onChange([...rssUrls, trimmed]);
		}
		rssUrlInput = '';
	}

	function removeRssUrl(urlToRemove: string) {
		onChange(rssUrls.filter((u) => u !== urlToRemove));
	}
</script>

<div class="rss-config-section">
	<label for={`${idPrefix}_rss_url_input`}>{t('settings.feeds.rssLabel')}</label>
	<span class="input-hint">
		{t('settings.feeds.rssHint')}
	</span>

	<div class="tag-input-row">
		<input
			id={`${idPrefix}_rss_url_input`}
			type="url"
			class="tag-input"
			placeholder={t('settings.feeds.rssPlaceholder')}
			bind:value={rssUrlInput}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					addRssUrl();
				}
			}}
		/>
		<button type="button" class="btn-add-tag" onclick={addRssUrl} disabled={!rssUrlInput.trim()}>
			{t('settings.feeds.rssAddButton')}
		</button>
	</div>

	{#if rssInputError}
		<span class="rss-error-msg">{rssInputError}</span>
	{/if}

	{#if rssUrls.length > 0}
		<div class="rss-urls-list">
			{#each rssUrls as url (url)}
				<div class="rss-url-item">
					<span class="rss-url-icon"><Icon name="source.rss" size={14} /></span>
					<span class="rss-url-text" title={url}>{url}</span>
					<button
						type="button"
						class="btn-remove-rss"
						onclick={() => removeRssUrl(url)}
						aria-label={t('settings.feeds.rssRemoveAria')}
					>
						<Icon name="action.close" size={12} />
					</button>
				</div>
			{/each}
		</div>
	{/if}

	{#each rssUrls as url (url)}
		<input type="hidden" name="rssUrls" value={url} />
	{/each}
</div>

<style>
	.rss-config-section {
		display: flex;
		flex-direction: column;
		gap: 8px;
		background: #fff7ed;
		border: 1px solid #ffedd5;
		border-radius: var(--radius-md);
		padding: 12px;
	}
	.rss-config-section label {
		font-weight: bold;
		font-size: 0.9rem;
		color: #9a3412;
		margin-bottom: 2px;
	}
	.input-hint {
		font-size: 0.8rem;
		color: var(--text-muted);
		display: block;
	}
	.tag-input-row {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.tag-input {
		flex: 1;
		padding: 9px 14px;
		border: 1px solid var(--border-strong);
		border-radius: 20px;
		font-size: 0.9rem;
		background: var(--bg-surface);
		outline: none;
		transition: border-color 0.15s;
	}
	.tag-input:focus {
		border-color: var(--primary);
	}
	.btn-add-tag {
		padding: 9px 16px;
		background: var(--primary);
		color: var(--text-on-accent);
		border: none;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s;
		white-space: nowrap;
	}
	.btn-add-tag:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.btn-add-tag:not(:disabled):hover {
		background: var(--accent-hover);
	}
	.rss-error-msg {
		color: var(--danger-hover);
		font-size: 0.8rem;
		font-weight: 500;
	}
	.rss-urls-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 4px;
	}
	.rss-url-item {
		display: flex;
		align-items: center;
		gap: 8px;
		background: var(--bg-surface);
		border: 1px solid #fed7aa;
		border-radius: var(--radius-sm);
		padding: 6px 10px;
		font-size: 0.85rem;
	}
	.rss-url-icon {
		color: #ea580c;
		display: flex;
		align-items: center;
		flex-shrink: 0;
	}
	.rss-url-text {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-heading);
		font-family: monospace;
		font-size: 0.8rem;
	}
	.btn-remove-rss {
		background: none;
		border: none;
		color: var(--text-faint);
		cursor: pointer;
		padding: 2px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-xs);
		transition:
			color 0.15s,
			background 0.15s;
	}
	.btn-remove-rss:hover {
		color: var(--danger);
		background: var(--danger-soft);
	}
</style>
