<script lang="ts">
	/**
	 * @component Post
	 * @domain Post
	 * @description Composant central d'affichage d'une publication dans le flux
	 * @responsibilities
	 * - Orchestrer l'en-tête (PostHeader), le contenu média / texte, la barre d'actions et les commentaires
	 * - Gérer les états spéciaux (supprimé, auteur bloqué, masqué, RSS)
	 * - Prendre en charge les interactions comme le double-tap pour aimer
	 */
	import type { PostData, MenuAction } from '#lib/types/index.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { goto, invalidateAll } from '$app/navigation';
	import PostHeader from '#lib/components/post/PostHeader.svelte';
	import CommentSection from '#lib/components/comments/CommentSection.svelte';
	import PostCarousel from '#lib/components/post/PostCarousel.svelte';
	import PostActionsBar from '#lib/components/post/PostActionsBar.svelte';
	import { fromAction } from 'svelte/attachments';
	import { trackView } from '#lib/client/utils/viewTracker.ts';
	import RichContent from '#lib/components/ui/RichContent.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { t } from '#lib/i18n/index.ts';
	import { isAdminOrOwner } from '#lib/permissions/roles.ts';
	import { formatUserHandle } from '#lib/utils/handle.ts';

	import { togglePostHide } from '#lib/client/api/postActions.ts';
	import { getEffectiveHidden } from '#lib/client/stores/postState.svelte.ts';
	import { removePostFromMainFeedMemory } from '#lib/client/stores/feedMemory.svelte.ts';
	import DoubleTapDetector from '#lib/components/ui/DoubleTapDetector.svelte';
	import { apiToggleLike } from '#lib/client/api/api.ts';
	import { clearProfileState } from '#lib/client/stores/profileMemory.svelte.ts';
	import AssetPostCard from '#lib/components/post/AssetPostCard.svelte';
	import RssPostCard from '#lib/components/post/RssPostCard.svelte';
	import OpenOnMyInstanceBar from '#lib/components/post/OpenOnMyInstanceBar.svelte';
	import {
		applyMaterializedPostId,
		isEphemeralFederatedPost,
		materializeFederatedPost
	} from '#lib/client/api/federation.ts';

	interface Props {
		/** Données complètes de la publication */
		post: PostData;
	}

	let { post }: Props = $props();

	let isDeleted = $state(false);
	let isBlockedAuthor = $state(false);
	let isCommentSectionOpen = $state(false);

	let textContainerElement: HTMLDivElement | undefined = $state();
	let isTextExpanded = $state(false);
	let showReadMoreBtn = $state(false);

	$effect(() => {
		if (textContainerElement) {
			showReadMoreBtn = textContainerElement.scrollHeight > textContainerElement.clientHeight + 4;
		}
	});

	let isLoggedIn = $derived(Boolean(page.data.sessionUser));
	let isAdmin = $derived(isAdminOrOwner(page.data.sessionUser?.role));
	let isEphemeralRemote = $derived(isEphemeralFederatedPost(post.id));
	let isOwnPost = $derived(
		page.data.sessionUser?.id === post.author.id && !post.isSystem && !post.remoteDomain
	);
	let isSystemPost = $derived(Boolean(post.isSystem));
	let isSimpleText = $derived(
		post.mediaUrls && post.mediaUrls.length === 1 && post.mediaUrls[0].type === 'text'
	);
	let isRssPost = $derived(post.postType === 'rss' || Boolean(post.rssItem));

	let isHidden = $derived(getEffectiveHidden(post));
	let isDoubleTapEnabled = $derived(Boolean(page.data?.sessionUser?.doubleTap));

	async function handleDoubleTapLike() {
		if (!page.data?.sessionUser) {
			goto(resolve('login'));
			return;
		}

		const nextLiked = !post.isLiked;
		post.isLiked = nextLiked;
		post.likesCount = nextLiked
			? (post.likesCount ?? 0) + 1
			: Math.max(0, (post.likesCount ?? 1) - 1);

		try {
			const res = await apiToggleLike(post.id, nextLiked ? 'like' : 'unlike');
			applyMaterializedPostId(post, res?.materializedPostId);
			clearProfileState(post.author.username, 'likes');
		} catch (e) {
			console.error('Erreur double tap like:', e);
			post.isLiked = !nextLiked;
			post.likesCount = !nextLiked
				? (post.likesCount ?? 0) + 1
				: Math.max(0, (post.likesCount ?? 1) - 1);
		}
	}

	async function handleDelete() {
		if (!confirm(t('feed.post.deleteConfirm'))) return;

		try {
			const res = await fetch(`/api/posts/${post.id}`, { method: 'DELETE' });
			if (res.ok) {
				isDeleted = true;
				removePostFromMainFeedMemory(post.id);
			} else {
				alert(t('feed.post.deleteError'));
			}
		} catch (e) {
			console.error('Erreur réseau lors de la suppression:', e);
			alert(t('feed.post.deleteNetworkError'));
		}
	}

	async function handleBlockAuthor() {
		if (!confirm(t('feed.post.blockConfirm', { username: post.author.username }))) {
			return;
		}

		try {
			const res = await fetch('/api/users/block', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targetUserId: post.author.id,
					targetUsername: post.author.username,
					action: 'block'
				})
			});
			if (res.ok) {
				isBlockedAuthor = true;
				removePostFromMainFeedMemory(post.id);
				await invalidateAll();
			} else {
				alert(t('feed.post.blockError'));
			}
		} catch (e) {
			console.error('Erreur réseau lors du blocage:', e);
			alert(t('feed.post.blockNetworkError'));
		}
	}

	let postActions = $derived.by<MenuAction[]>(() => {
		const actions: MenuAction[] = [
			{ label: t('feed.post.actionHide'), onClick: () => togglePostHide(post, true) },
			{
				label: t('feed.post.actionReport'),
				dividerBelow: isOwnPost || (!isOwnPost && !isSystemPost),
				onClick: () => alert(t('feed.post.comingSoon'))
			}
		];

		if (!isOwnPost && !isSystemPost && isLoggedIn) {
			actions.push({
				label: t('feed.post.actionBlock', { username: post.author.username }),
				variant: 'danger',
				dividerBelow: isAdmin,
				onClick: handleBlockAuthor
			});
		}

		if (isOwnPost || (isSystemPost && isAdmin)) {
			if (!isSystemPost) {
				actions.push({
					label: t('feed.post.actionEdit'),
					onClick: () => goto(resolve(`modifier_post/${post.id}`), { state: { showBack: true } })
				});
			}
			actions.push({
				label: t('feed.post.actionDelete'),
				variant: 'danger',
				onClick: handleDelete
			});
		}
		return actions;
	});
</script>

{#if isDeleted}
	<div class="deleted-message">
		<span class="icon"><Icon name="action.delete" size={24} /></span>
		<p>{t('feed.post.deleted')}</p>
	</div>
{:else if isBlockedAuthor}
	<div class="deleted-message">
		<span class="icon"><Icon name="status.lock" size={24} /></span>
		<p>
			{t('feed.post.blockedUser', {
				handle: formatUserHandle(post.author.username, page.url.host)
			})}
		</p>
	</div>
{:else if isHidden}
	<div class="hidden-post">
		<p>{t('feed.post.hidden')}</p>
		<button type="button" onclick={() => togglePostHide(post, false)} class="btn-undo">
			{t('feed.post.undo')}
		</button>
	</div>
{:else if isRssPost}
	<RssPostCard {post} />
{:else}
	<article
		id="post-{post.id}"
		class="post"
		{@attach fromAction(trackView, () => (isLoggedIn && !isEphemeralRemote ? post.id : ''))}
	>
		<PostHeader
			{post}
			{isLoggedIn}
			{isOwnPost}
			{isSystemPost}
			{postActions}
			onVisibilityChange={(newVis, newGroupId) => {
				post.visibility = newVis;
				post.groupId = newGroupId || null;
			}}
		/>

		{#if post.content}
			<div class="post-content">
				<p><RichContent content={post.content} /></p>
			</div>
		{/if}

		{#if isSimpleText && post.mediaUrls && post.mediaUrls.length > 0}
			<div class="text-post-wrapper">
				<div
					class="tweet-text {isTextExpanded ? 'expanded' : 'clamped'}"
					style="text-align: {post.mediaUrls[0].align || 'left'};"
					bind:this={textContainerElement}
				>
					<RichContent content={post.mediaUrls[0].content} />
				</div>
				{#if showReadMoreBtn && !isTextExpanded}
					<div class="text-fade-overlay"></div>

					<button type="button" class="see-more-btn" onclick={() => (isTextExpanded = true)}>
						{t('feed.post.seeMore')}
					</button>
				{/if}
			</div>
		{:else if post.mediaUrls && post.mediaUrls.length > 0}
			{#if isDoubleTapEnabled && (isLoggedIn || !isEphemeralRemote)}
				<DoubleTapDetector showHeartFeedback={!post.isLiked} onDoubleTap={handleDoubleTapLike}>
					<PostCarousel mediaUrls={post.mediaUrls} />
				</DoubleTapDetector>
			{:else}
				<PostCarousel mediaUrls={post.mediaUrls} />
			{/if}
		{/if}

		{#if post.attachedPack}
			<AssetPostCard
				pack={post.attachedPack}
				postId={post.id}
				authorUsername={post.author.username}
				postAuthorId={post.author.id}
			/>
		{/if}

		{#if post.tags && post.tags.length > 0}
			<div class="post-tags-row">
				{#each post.tags as tag (tag)}
					<a href={resolve(`tag/${encodeURIComponent(tag)}`)} class="tag-pill">#{tag}</a>
				{/each}
			</div>
		{/if}

		{#if !isLoggedIn && isEphemeralRemote}
			<div class="remote-post-footer">
				<span class="remote-stats">
					{t('feed.post.remoteStats', {
						likes: post.likesCount,
						count: post.commentsCount
					})}
				</span>
				{#if post.remoteUrl}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={post.remoteUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="remote-origin-link"
					>
						{t('feed.post.viewOnRemote', { domain: post.remoteDomain })}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</div>
		{:else}
			<PostActionsBar
				postId={post.id}
				isLiked={post.isLiked}
				likesCount={post.likesCount}
				commentsCount={post.commentsCount}
				authorUsername={post.author.username}
				onlikechange={(liked, count, materializedPostId) => {
					post.isLiked = liked;
					post.likesCount = count;
					applyMaterializedPostId(post, materializedPostId);
				}}
				ontogglecomments={async () => {
					if (!isCommentSectionOpen && isLoggedIn && isEphemeralRemote) {
						await materializeFederatedPost(post);
					}
					isCommentSectionOpen = !isCommentSectionOpen;
				}}
			/>

			<CommentSection
				postId={post.id}
				bind:isOpen={isCommentSectionOpen}
				onCommentAdded={() => {
					post.commentsCount++;
				}}
				onCommentDeleted={(deletedCount) => {
					post.commentsCount = Math.max(0, post.commentsCount - deletedCount);
				}}
			/>

			{#if !isLoggedIn && !isSystemPost && !post.remoteDomain}
				<OpenOnMyInstanceBar postId={post.id} />
			{/if}
		{/if}
	</article>
{/if}

<style>
	.post {
		background-color: var(--bg-surface);
		border-bottom: 1px solid var(--border-color);
		padding: 16px 0;
		max-width: 500px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		scroll-margin-top: 64px;
	}
	.post-content {
		padding: 0 16px 12px;
		font-size: 0.95rem;
		line-height: 1.4;
		color: var(--text-primary);
	}
	.post-content p {
		margin: 0;
	}
	.text-post-wrapper {
		position: relative;
		margin: 0 16px 12px;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.tweet-text {
		font-size: 1.1rem;
		line-height: 1.5;
		color: var(--text-primary);
		white-space: pre-wrap;
		word-break: break-word;
	}
	.tweet-text.clamped {
		max-height: min(65vh, 480px);
		overflow: hidden;
	}
	.tweet-text.expanded {
		max-height: none;
		overflow: visible;
	}
	.text-fade-overlay {
		position: absolute;
		bottom: 32px;
		left: 0;
		right: 0;
		height: 60px;
		background: linear-gradient(to bottom, transparent, var(--bg-surface));
		pointer-events: none;
	}
	.see-more-btn {
		background: none;
		border: none;
		color: var(--primary);
		font-weight: 600;
		cursor: pointer;
		padding: 6px 0;
		font-size: 0.95rem;
		align-self: flex-start;
		margin-top: 4px;
	}
	.hidden-post {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 24px 16px;
		background: var(--bg-default);
		border-bottom: 1px solid var(--border-color);
		color: var(--text-muted);
	}
	.btn-undo {
		background: none;
		border: 1px solid var(--border-strong);
		padding: 6px 12px;
		border-radius: var(--radius-xl);
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 600;
	}
	.deleted-message {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 32px 16px;
		background-color: var(--bg-surface);
		border-bottom: 1px solid var(--border-color);
		color: var(--text-muted);
		gap: 8px;
	}
	.deleted-message .icon {
		font-size: 1.5rem;
	}
	.deleted-message p {
		margin: 0;
		font-size: 0.9rem;
		font-weight: 500;
	}
	.post-tags-row {
		display: flex;
		flex-wrap: nowrap;
		overflow-x: auto;
		gap: 6px;
		padding: 6px 16px;
		scrollbar-width: none;
		-ms-overflow-style: none;
	}
	.post-tags-row::-webkit-scrollbar {
		display: none;
	}
	.tag-pill {
		display: inline-block;
		white-space: nowrap;
		flex-shrink: 0;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--primary);
		text-decoration: none;
		padding: 2px 8px;
		border-radius: var(--radius-lg);
		background: var(--accent-soft);
		transition:
			background 0.15s,
			color 0.15s;
	}
	.tag-pill:hover {
		background: var(--accent-soft);
		color: var(--accent-hover);
	}
	.remote-post-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 14px;
		font-size: 0.84rem;
		color: var(--text-muted);
		border-top: 1px solid var(--border-color);
	}
	.remote-origin-link {
		color: var(--accent-text);
		font-weight: 600;
		text-decoration: none;
	}
	.remote-origin-link:hover {
		text-decoration: underline;
	}
</style>
