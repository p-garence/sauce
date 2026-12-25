<script lang="ts">
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import Post from '#lib/components/post/Post.svelte'; // Votre composant existant !
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { data } = $props();
</script>

<div class="single-post-page">
	<!-- Le PageHeader permet de revenir au flux ou au profil -->
	<PageHeader title={t('publish.single.title')} back_location="/" />

	<main class="post-container">
		{#if data.post}
			<Post post={data.post} />
		{:else}
			<div class="not-found-message">
				<span class="icon"><Icon name="action.delete" size={32} /></span>
				<h2>{t('publish.single.notFoundTitle')}</h2>
				<p>{t('publish.single.notFoundDescription')}</p>
				<a href={resolve('flux')} class="btn-home">{t('publish.single.backToFeed')}</a>
			</div>
		{/if}
	</main>
</div>

<style>
	.single-post-page {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		flex: 1;

		/* Espace en bas pour la navigation mobile */
		padding-bottom: calc(var(--nav-height, 60px) + env(safe-area-inset-bottom) + 20px);
	}

	.post-container {
		/* Permet au composant Post de ne pas être collé aux bords sur certains écrans */
		width: 100%;
	}

	.not-found-message {
		padding: 64px 20px;
		text-align: center;
		color: var(--text-secondary);
		display: flex;
		flex-direction: column;
		align-items: center;
	}
	.not-found-message .icon {
		font-size: 3rem;
		margin-bottom: 16px;
		display: block;
	}
	.not-found-message h2 {
		margin: 0 0 8px 0;
		color: var(--text-heading);
	}
	.not-found-message p {
		margin: 0 0 24px 0;
		color: var(--text-muted);
	}

	.btn-home {
		background: var(--accent);
		color: var(--text-on-accent);
		text-decoration: none;
		padding: 10px 20px;
		border-radius: var(--radius-md);
		font-weight: bold;
	}
</style>
