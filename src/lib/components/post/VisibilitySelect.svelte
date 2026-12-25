<!--
  @component VisibilitySelect
  @domain post
  @description Sélecteur de visibilité d'une publication ou story (public, abonnés, réseau, groupe, privé).
-->
<script lang="ts">
	import { page } from '$app/state';
	import type { PostVisibility, UserGroup } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		postId = null as string | null,
		// On accepte le type exact ou 'public' par défaut
		initialVisibility = 'public' as PostVisibility,
		// Optionnel : l'ID du groupe si la visibilité est 'group'
		initialGroupId = null as string | null,
		// onToggle renvoie maintenant exactement ce qu'attend ton composant parent
		onToggle = null as ((visibility: PostVisibility, groupId?: string | null) => void) | null
	} = $props();

	let isPublicInstance = $derived(
		page.data.instanceSettings?.privacySettings?.isPublicInstance !== false
	);

	let effectiveInitialVisibility = $derived(
		!postId && !isPublicInstance && initialVisibility === 'public'
			? (page.data.instanceSettings?.privacySettings?.defaultPostVisibility === 'public'
					? 'followers'
					: page.data.instanceSettings?.privacySettings?.defaultPostVisibility) || 'followers'
			: initialVisibility
	);

	// L'astuce : La valeur interne du select est un string composite (ex: "public", "network", ou "group:123")
	function getInternalValue(vis: PostVisibility, gId: string | null) {
		return vis === 'group' && gId ? `group:${gId}` : vis;
	}

	// 1. Vérité serveur
	let serverValue = $derived(getInternalValue(effectiveInitialVisibility, initialGroupId));
	// 2. Override optimiste local
	let optimisticValue = $state<string | null>(null);
	// 3. Fusion
	let value = $derived(optimisticValue !== null ? optimisticValue : serverValue);
	let isLoading = $state(false);

	let groups = $derived((page.data.userGroups as UserGroup[]) || []);

	async function handleChange(e: Event) {
		const select = e.target as HTMLSelectElement;
		const newValue = select.value;

		if (newValue === '__create_group__') {
			window.location.href = '/parametres?tab=groups';
			return;
		}

		// Décorticage de la valeur du select
		let newVisibility: PostVisibility;
		let newGroupId: string | null = null;

		if (newValue.startsWith('group:')) {
			newVisibility = 'group';
			newGroupId = newValue.split(':')[1];
		} else {
			// TypeScript sait maintenant que newValue fait partie de PostVisibility
			// (sauf 'group', géré au-dessus)
			newVisibility = newValue as PostVisibility;
		}

		// Si utilisé en création (sans postId)
		if (!postId) {
			optimisticValue = newValue;
			if (onToggle) onToggle(newVisibility, newGroupId);
			return;
		}

		isLoading = true;
		try {
			const payload: { visibility: PostVisibility; groupId?: string } = {
				visibility: newVisibility,
				...(newGroupId ? { groupId: newGroupId } : {})
			};

			const res = await fetch(`/api/posts/${postId}/visibility`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});

			if (res.ok) {
				optimisticValue = newValue;
				if (onToggle) onToggle(newVisibility, newGroupId);
			} else {
				optimisticValue = null;
				alert(t('feed.visibility.updateError'));
			}
		} catch (err) {
			console.error(err);
			optimisticValue = null;
		} finally {
			isLoading = false;
		}
	}
</script>

<div class="visibility-wrapper">
	<span class="visibility-icon" aria-hidden="true">
		<Icon name="status.visibility" size={15} />
	</span>
	<select
		bind:value
		onchange={handleChange}
		disabled={isLoading}
		class="visibility-select"
		aria-label={t('feed.visibility.ariaLabel')}
	>
		{#if isPublicInstance}
			<option value="public">{t('feed.visibility.public')}</option>
		{:else if postId && initialVisibility === 'public'}
			<option value="public" disabled>{t('feed.visibility.publicRestricted')}</option>
		{/if}
		<option value="network">{t('feed.visibility.network')}</option>
		<option value="followers">{t('feed.visibility.followers')}</option>
		<option value="private">{t('feed.visibility.private')}</option>

		{#if groups.length > 0}
			<option disabled>{t('feed.visibility.myGroups')}</option>

			{#each groups as group (group.id)}
				<option value="group:{group.id}">
					{group.name}
				</option>
			{/each}
		{:else}
			<option disabled>{t('feed.visibility.myGroups')}</option>
			<option value="__create_group__">{t('feed.visibility.createGroup')}</option>
		{/if}
	</select>

	{#if isLoading}
		<span class="loader"><Icon name="status.time" size={14} /></span>
	{/if}
</div>

<style>
	.visibility-wrapper {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.visibility-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		flex-shrink: 0;
	}
	.visibility-select {
		padding: 6px 10px;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		background-color: var(--bg-surface);
		font-size: 0.85rem;
		color: var(--text-secondary);
		cursor: pointer;
		outline: none;
	}
	.visibility-select:focus {
		border-color: var(--accent);
	}
	.visibility-select:disabled {
		opacity: 0.7;
		cursor: not-allowed;
	}

	option {
		font-weight: normal;
		color: var(--text-heading);
	}

	.loader {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		animation: ui-spin 1s linear infinite;
	}
</style>
