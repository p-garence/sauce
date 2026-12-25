<script lang="ts">
	/**
	 * @component AdminPostsTab
	 * @domain Admin / Posts
	 * @description Onglet de modération des publications
	 * @responsibilities
	 * - Afficher la liste paginée par curseur des publications
	 * - Filtrer par contenu textuel ou nom d'auteur
	 * - Gérer les posts système vs utilisateurs
	 * - Supprimer définitivement une publication
	 * - Charger dynamiquement les publications suivantes
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { untrack, tick } from 'svelte';
	import FormattedDate from '#lib/components/ui/FormattedDate.svelte';
	import ActionMenu from '#lib/components/ui/ActionMenu.svelte';
	import LoadMoreFooter from '#lib/components/ui/LoadMoreFooter.svelte';
	import type { MenuAction } from '#lib/types/index.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { t } from '#lib/i18n/index.ts';

	export interface AdminPostAuthor {
		id?: string;
		username?: string | null;
		name?: string | null;
	}

	export interface AdminPostItem {
		id: string;
		content: string | null;
		author?: AdminPostAuthor | null;
		isSystem?: boolean;
		mediaUrls?: unknown;
		canView?: boolean;
		visibility: string;
		likesCount?: number;
		commentsCount?: number;
		createdAt: string | Date;
	}

	interface Props {
		/** Liste initiale des publications */
		initialPosts: AdminPostItem[];
		/** Curseur initial de pagination */
		initialCursor: string | null;
		/** Nombre total de publications sur l'instance */
		totalPosts: number;
	}

	let { initialPosts = [], initialCursor = null, totalPosts = 0 }: Props = $props();

	let postSearch = $state('');
	let postsList = $state(untrack(() => [...initialPosts]));
	let postsCursor = $state(untrack(() => initialCursor));
	let isLoadingMorePosts = $state(false);

	let hiddenActionForm = $state<HTMLFormElement>();
	let selectedPostId = $state('');

	function submitAction(postId: string, confirmMessage?: string) {
		if (confirmMessage && !confirm(confirmMessage)) return;
		selectedPostId = postId;
		tick().then(() => {
			hiddenActionForm?.requestSubmit();
		});
	}

	function getPostActions(post: AdminPostItem): MenuAction[] {
		const list: MenuAction[] = [];
		if (post.canView !== false) {
			list.push({
				label: t('admin.posts.actionView'),
				onClick: () => {
					window.open(resolve(`post/${post.id}`), '_blank');
				}
			});
		}
		list.push({
			label: t('admin.posts.actionDelete'),
			variant: 'danger',
			onClick: () => {
				submitAction(post.id, t('admin.posts.confirmDelete'));
			}
		});
		return list;
	}

	$effect(() => {
		postsList = [...initialPosts];
		postsCursor = initialCursor;
	});

	async function loadMorePosts() {
		if (!postsCursor || isLoadingMorePosts) return;
		isLoadingMorePosts = true;
		try {
			const res = await fetch(
				`/api/admin/posts?cursor=${encodeURIComponent(postsCursor)}&limit=25`
			);
			if (res.ok) {
				const json = await res.json();
				postsList = [...postsList, ...json.posts];
				postsCursor = json.nextCursor;
			}
		} catch (e) {
			console.error('Erreur chargement posts admin:', e);
		} finally {
			isLoadingMorePosts = false;
		}
	}

	const filteredPosts = $derived(
		postsList.filter((p) => {
			const query = postSearch.toLowerCase().trim();
			if (!query) return true;

			return (
				(p.content && p.content.toLowerCase().includes(query)) ||
				(p.author?.username && p.author.username.toLowerCase().includes(query)) ||
				(p.author?.name && p.author.name.toLowerCase().includes(query))
			);
		})
	);
</script>

<section class="tab-section">
	<form
		method="POST"
		action="?/deletePost"
		{@attach enhance(() => {
			return async ({ update }) => {
				await update();
			};
		})}
		bind:this={hiddenActionForm}
		class="hidden-form"
	>
		<input type="hidden" name="postId" value={selectedPostId} />
	</form>

	<div class="section-toolbar">
		<input
			type="search"
			placeholder={t('admin.posts.searchPlaceholder')}
			bind:value={postSearch}
			class="search-input"
		/>
		<span class="results-count">
			{t('admin.posts.resultsCount', { shown: filteredPosts.length, total: totalPosts })}
		</span>
	</div>

	<div class="table-container">
		<table class="admin-table">
			<thead>
				<tr>
					<th>{t('admin.posts.colAuthor')}</th>
					<th>{t('admin.posts.colContent')}</th>
					<th>{t('admin.posts.colVisibility')}</th>
					<th>{t('admin.posts.colInteractions')}</th>
					<th>{t('admin.posts.colDate')}</th>
					<th class="actions-header">{t('admin.posts.colActions')}</th>
				</tr>
			</thead>
			<tbody>
				{#each filteredPosts as post (post.id)}
					<tr>
						<td>
							{#if post.isSystem}
								<span class="badge badge-system">{t('admin.posts.systemBadge')}</span>
								<br />
								<span class="sub-text">{t('admin.posts.systemSub')}</span>
							{:else}
								<strong>
									{post.author?.username
										? formatUserHandle(post.author.username, page.url.host)
										: t('admin.appearance.anonymous')}
								</strong>
								<br />
								<span class="sub-text">{post.author?.name || ''}</span>
							{/if}
						</td>
						<td class="post-content-cell">
							{#if post.canView !== false}
								<p class="post-snippet">
									{post.content
										? post.content.length > 80
											? post.content.slice(0, 80) + '...'
											: post.content
										: t('admin.posts.noText')}
								</p>
								{#if Array.isArray(post.mediaUrls) && post.mediaUrls.length > 0}
									<span class="badge badge-media">
										{t('admin.posts.mediaCount', { count: post.mediaUrls.length })}
									</span>
								{/if}
							{:else}
								<div class="private-content-warning">
									<span class="badge badge-private">{t('admin.posts.privateBadge')}</span>
									<span class="sub-text italic">{t('admin.posts.privateHint')}</span>
								</div>
							{/if}
						</td>
						<td>
							<span class="badge badge-vis">{post.visibility}</span>
						</td>
						<td>
							<span class="sub-text">
								{t('admin.posts.interactionsStat', {
									likes: post.likesCount ?? 0,
									comments: post.commentsCount ?? 0
								})}
							</span>
						</td>
						<td>
							<FormattedDate date={post.createdAt} class="sub-text" />
						</td>
						<td class="actions-cell">
							<div class="actions-wrapper">
								<ActionMenu actions={getPostActions(post)} />
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<LoadMoreFooter
		hasMore={Boolean(postsCursor)}
		loading={isLoadingMorePosts}
		loadedCount={postsList.length}
		totalCount={totalPosts}
		itemLabel={t('admin.posts.loadMoreItemLabel')}
		allLoadedText={t('admin.posts.allLoaded', { count: postsList.length })}
		onLoadMore={loadMorePosts}
	/>
</section>

<style>
	.post-content-cell {
		max-width: 320px;
	}

	.post-snippet {
		margin: 0 0 4px 0;
		color: var(--text-heading);
		word-break: break-word;
	}

	.badge-system {
		background: var(--warning-soft);
		color: var(--warning-text);
		border: 1px solid var(--warning-border);
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.private-content-warning {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
</style>
