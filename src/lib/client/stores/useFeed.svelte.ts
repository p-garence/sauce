/**
 * @module client/useFeed
 * @description Composable Svelte 5 gérant la pagination infinie, le tri et le cache d'un flux de publications.
 */

import { saveProfileState, getProfileState } from './profileMemory.svelte.ts';
import { saveMainFeedState, getMainFeedState } from './feedMemory.svelte.ts';
import type { PostData, PostSortMode, SerializedPost } from '#lib/types/index.ts';
import { SvelteDate } from 'svelte/reactivity';

type FeedOptions = {
	username?: string;
	profileId?: string;
	feedType: 'posts' | 'likes' | 'flux';
	feedId?: string;
	initialPosts: PostData[];
	initialCursor: string | null;
	initialSortMode?: string;
	loadNumber: number;
};

/**
 * Initialise un contrôleur réactif de flux (publications, curseur, chargement progressif et persistance en cache).
 */
export function useFeed(optionsParam: FeedOptions | (() => FeedOptions)) {
	const getOpts = typeof optionsParam === 'function' ? optionsParam : () => optionsParam;
	const initial = getOpts();

	// 1. Try to load from cache
	let cache: {
		posts: PostData[];
		nextCursor: string | null;
		sortMode?: string;
		scrollY?: number;
	} | null = null;
	if (initial.username && (initial.feedType === 'posts' || initial.feedType === 'likes')) {
		cache = getProfileState(initial.username, initial.feedType);
	} else if (initial.feedType === 'flux') {
		cache = getMainFeedState(initial.feedId || '');
	}

	// 2. Initialize state
	let posts = $state<PostData[]>(cache?.posts || initial.initialPosts);
	let nextCursor = $state<string | null>(
		cache?.nextCursor !== undefined ? cache.nextCursor : initial.initialCursor
	);
	let sortMode = $state<PostSortMode>(
		(cache?.sortMode || initial.initialSortMode || 'chrono') as PostSortMode
	);
	let isLoadingMore = $state(false);

	const hasMore = $derived(!!nextCursor);

	// 3. The universal loadMore function
	async function loadMore(activeFeedId?: string) {
		const opts = getOpts();
		// activeFeedId is for the flux
		if (isLoadingMore || !nextCursor) return;
		isLoadingMore = true;

		try {
			let url = '';

			if (opts.feedType === 'flux') {
				url = `/api/feed-posts?cursor=${nextCursor}&feedId=${activeFeedId || ''}&limit=${opts.loadNumber}`;
			} else {
				url = `/api/user-posts?numberOfPost=${opts.loadNumber}&authorId=${opts.profileId}&type=${opts.feedType}&sort=${sortMode}&cursor=${encodeURIComponent(nextCursor)}`;
			}

			const res = await fetch(url);

			if (res.ok) {
				const json = (await res.json()) as { posts: SerializedPost[]; nextCursor: string | null };
				const formattedPosts = json.posts.map((p) => ({
					...p,
					createdAt: new SvelteDate(p.createdAt)
				}));

				posts = [...posts, ...formattedPosts];
				nextCursor = json.nextCursor;

				// Save to cache
				if (opts.username && (opts.feedType === 'posts' || opts.feedType === 'likes')) {
					saveProfileState(opts.username, opts.feedType, posts, nextCursor, sortMode);
				} else if (opts.feedType === 'flux') {
					saveMainFeedState(
						opts.feedId || activeFeedId || '',
						posts,
						nextCursor,
						typeof window !== 'undefined' ? window.scrollY : 0
					);
				}
			}
		} catch (e) {
			console.error('Feed load error:', e);
		} finally {
			isLoadingMore = false;
		}
	}

	// A helper to manually reset the feed (useful when changing sort mode or refreshing)
	function reset(newPosts: PostData[], newCursor: string | null) {
		const opts = getOpts();

		posts = newPosts;
		nextCursor = newCursor;
		if (opts.username && (opts.feedType === 'posts' || opts.feedType === 'likes')) {
			saveProfileState(opts.username, opts.feedType, posts, nextCursor, sortMode);
		} else if (opts.feedType === 'flux') {
			saveMainFeedState(opts.feedId || '', posts, nextCursor, 0);
		}
	}

	return {
		get posts() {
			return posts;
		},
		get nextCursor() {
			return nextCursor;
		},
		get sortMode() {
			return sortMode;
		},
		set sortMode(val) {
			sortMode = val;
		},
		get isLoadingMore() {
			return isLoadingMore;
		},
		get hasMore() {
			return hasMore;
		},
		loadMore,
		reset
	};
}
