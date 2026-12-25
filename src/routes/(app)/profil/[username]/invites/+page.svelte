<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import { t } from '#lib/i18n/index.ts';
	let { data } = $props();

	// 1. Vérité serveur (réactive si data change)
	let serverRequests = $derived(data.pendingRequests);

	// 2. IDs masqués localement (optimiste)
	let removedIds = new SvelteSet<string>();

	// 3. Fusion des deux
	let requests = $derived(serverRequests.filter((r: { id: string }) => !removedIds.has(r.id)));

	async function handleAction(followerId: string, action: 'accept' | 'refuse') {
		removedIds.add(followerId);

		try {
			const res = await fetch('/api/follow/manage', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ followerId, action })
			});

			if (!res.ok) {
				removedIds.delete(followerId);
			}
		} catch {
			removedIds.delete(followerId);
		}
	}
</script>

<div class="page-container">
	<PageHeader
		title={t('feed.profilePage.pendingTitle')}
		subtitle={t('feed.profilePage.pendingSubtitle', { count: requests.length })}
		back_location="/profil/{data.profile.username}"
	/>

	<div class="list-container">
		{#if requests.length === 0}
			<EmptyState icon="status.users" message={t('feed.profilePage.pendingEmpty')} />
		{/if}

		{#each requests as req (req.id)}
			<div class="request-row">
				<a href={resolve(`profil/${req.username}`)} class="user-info">
					<Avatar
						src={req.image}
						name={req.name}
						username={req.username}
						alt={req.username || 'Avatar'}
						size="44px"
					/>
					<div class="names">
						<strong>{req.name || req.username}</strong>
						<span>{formatUserHandle(req.username, page.url.host)}</span>
					</div>
				</a>
				<div class="actions">
					<button class="btn accept" onclick={() => handleAction(req.id, 'accept')}>
						{t('feed.profilePage.confirmRequest')}
					</button>
					<button class="btn refuse" onclick={() => handleAction(req.id, 'refuse')}>
						{t('common.actions.delete')}
					</button>
				</div>
			</div>
		{/each}
	</div>
</div>

<style>
	.page-container {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		flex: 1;
	}
	.list-container {
		padding: 16px;
	}

	.request-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 12px 0;
		border-bottom: 1px solid var(--border-subtle);
	}
	.user-info {
		display: flex;
		align-items: center;
		gap: 12px;
		text-decoration: none;
		color: inherit;
		flex: 1;
		min-width: 0;
	}

	.names {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.names strong {
		font-size: 0.95rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.names span {
		font-size: 0.85rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.actions {
		display: flex;
		gap: 8px;
		flex-shrink: 0;
		margin-left: 12px;
	}
	.btn {
		padding: 6px 12px;
		border-radius: var(--radius-xs);
		font-weight: bold;
		cursor: pointer;
		border: none;
		font-size: 0.85rem;
	}
	.btn.accept {
		background: var(--accent);
		color: var(--text-on-accent);
	}
	.btn.refuse {
		background: var(--bg-subtle);
		color: var(--text-heading);
	}
</style>
