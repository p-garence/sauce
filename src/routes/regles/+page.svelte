<!--
  @component InstanceRulesPage
  @domain public
  @description Page dédiée affichant les règles d'utilisation définies par l'administration de l'instance.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<main class="rules-page">
	<article class="rules-card">
		<header class="rules-header">
			{#if data.instanceIconUrl}
				<img src={data.instanceIconUrl} alt={data.instanceName} class="instance-logo" />
			{/if}
			<div>
				<h1>{t('auth.rules.title', { name: data.instanceName })}</h1>
				{#if data.instanceDescription}
					<p class="subtitle">{data.instanceDescription}</p>
				{/if}
			</div>
		</header>

		{#if data.instanceRules.trim()}
			<div class="rules-body">{data.instanceRules}</div>
		{:else}
			<p class="empty-rules">
				{t('auth.rules.empty')}
			</p>
		{/if}

		<footer class="rules-footer">
			<a href={resolve('/')} class="back-btn">{t('auth.rules.back')}</a>
		</footer>
	</article>
</main>

<style>
	.rules-page {
		min-height: 100vh;
		background: var(--bg-page);
		display: flex;
		justify-content: center;
		align-items: flex-start;
		padding: 32px 16px;
		box-sizing: border-box;
	}

	.rules-card {
		width: 100%;
		max-width: 720px;
		background: var(--bg-surface, var(--bg-card));
		border: 1px solid var(--border-subtle, var(--border-default));
		border-radius: 14px;
		padding: 28px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.rules-header {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.instance-logo {
		width: 52px;
		height: 52px;
		border-radius: var(--radius-lg);
		object-fit: cover;
		border: 1px solid var(--border-default);
		flex-shrink: 0;
	}

	h1 {
		margin: 0;
		font-size: 1.4rem;
		color: var(--text-primary);
	}

	.subtitle {
		margin: 4px 0 0;
		font-size: 0.9rem;
		color: var(--text-secondary);
	}

	.rules-body {
		white-space: pre-wrap;
		line-height: 1.6;
		font-size: 0.95rem;
		color: var(--text-primary);
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: 10px;
		padding: 18px;
	}

	.empty-rules {
		margin: 0;
		font-size: 0.92rem;
		color: var(--text-muted);
	}

	.rules-footer {
		display: flex;
		justify-content: flex-start;
	}

	.back-btn {
		display: inline-flex;
		align-items: center;
		padding: 8px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--bg-page);
		color: var(--text-primary);
		text-decoration: none;
		font-size: 0.88rem;
		font-weight: 600;
	}
</style>
