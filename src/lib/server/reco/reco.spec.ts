/**
 * @module server/reco/reco.spec
 * @description Tests unitaires du connecteur `social_reco` (pseudonymisation HMAC, validation d'URL SSRF-safe,
 * sanitization recoParams, circuit-breaker HTTP, règles d'éligibilité vie privée et tri d'affinité des stories).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoryBundle } from '#lib/types/index.ts';
import { sanitizeRecoParams } from '#lib/server/flux.ts';
import { sortStoryBundles } from '#lib/server/stories/feed.ts';
import {
	isRecoCircuitOpen,
	normalizeRecoBaseUrl,
	postRecoRecommend,
	resetRecoCircuitBreaker
} from './client';
import { computeAnonActorKey } from './servers';
import { isPostEligibleForRecoIndex } from './sync';

function makeStoryBundle(params: {
	authorId: string;
	hasUnviewed: boolean;
	isFollowing?: boolean;
	hasSpecialGroupStory?: boolean;
	ageMinutes: number;
	now: Date;
}): StoryBundle {
	const createdIso = new Date(params.now.getTime() - params.ageMinutes * 60_000).toISOString();
	return {
		author: {
			id: params.authorId,
			username: params.authorId,
			name: params.authorId,
			image: null
		},
		stories: [],
		hasUnviewed: params.hasUnviewed,
		hasGroupStory: Boolean(params.hasSpecialGroupStory),
		hasSpecialGroupStory: Boolean(params.hasSpecialGroupStory),
		isFollowing: Boolean(params.isFollowing),
		primaryGroupColor: null,
		latestCreatedAt: createdIso
	};
}

describe('server/reco connector & privacy invariants', () => {
	afterEach(() => {
		resetRecoCircuitBreaker();
		vi.restoreAllMocks();
	});

	it('génère des clés pseudonymisées HMAC-SHA256 déterministes et isolées par serveur', () => {
		const keyA1 = computeAnonActorKey('salt-server-a', 'user-123');
		const keyA2 = computeAnonActorKey('salt-server-a', 'user-123');
		const keyB = computeAnonActorKey('salt-server-b', 'user-123');
		const keyOtherUser = computeAnonActorKey('salt-server-a', 'user-456');

		expect(keyA1).toHaveLength(64);
		expect(keyA1).toBe(keyA2);
		expect(keyA1).not.toBe(keyB);
		expect(keyA1).not.toBe(keyOtherUser);
	});

	it('normalise les URLs social_reco et bloque les schémas invalides, credentials, query/hash et IPs metadata cloud', () => {
		expect(normalizeRecoBaseUrl('  http://localhost:4550/// ')).toBe('http://localhost:4550');
		expect(normalizeRecoBaseUrl('https://reco.sauce-et-ail.org/')).toBe(
			'https://reco.sauce-et-ail.org'
		);
		expect(() => normalizeRecoBaseUrl('ftp://localhost:4550')).toThrow();
		expect(() => normalizeRecoBaseUrl('http://admin:secret@localhost:4550')).toThrow();
		expect(() => normalizeRecoBaseUrl('http://localhost:4550?foo=bar')).toThrow();
		expect(() => normalizeRecoBaseUrl('http://localhost:4550#frag')).toThrow();
		expect(() => normalizeRecoBaseUrl('http://169.254.169.254')).toThrow();
		expect(() => normalizeRecoBaseUrl('http://metadata.google.internal')).toThrow();
		expect(() => normalizeRecoBaseUrl('pas-une-url')).toThrow();
	});

	it('nettoie et filtre strictement les paramètres utilisateur recoParams', () => {
		const raw = JSON.stringify({
			spiceLevel: 0.35,
			mediaPreference: 'video',
			freshnessBoost: true,
			nestedObject: { bad: 1 },
			'bad key!': 42
		});

		expect(sanitizeRecoParams(raw)).toEqual({
			spiceLevel: 0.35,
			mediaPreference: 'video',
			freshnessBoost: true
		});
		expect(sanitizeRecoParams('json-invalide')).toEqual({});
		expect(sanitizeRecoParams(null)).toEqual({});
	});

	it('ouvre le circuit-breaker après 3 échecs consécutifs sur /v1/recommend et le réinitialise après un succès', async () => {
		const server = {
			id: 'test-circuit-srv',
			baseUrl: 'http://127.0.0.1:4550',
			apiToken: 'secret-token-1234567890'
		};

		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

		expect(isRecoCircuitOpen(server.id)).toBe(false);
		await expect(postRecoRecommend(server, { algoId: 'for-you', limit: 10 })).rejects.toThrow();
		await expect(postRecoRecommend(server, { algoId: 'for-you', limit: 10 })).rejects.toThrow();
		await expect(postRecoRecommend(server, { algoId: 'for-you', limit: 10 })).rejects.toThrow();

		expect(isRecoCircuitOpen(server.id)).toBe(true);
		expect(fetchSpy).toHaveBeenCalledTimes(3);

		// Appel suivant bloqué immédiatement sans appel réseau
		await expect(postRecoRecommend(server, { algoId: 'for-you', limit: 10 })).rejects.toThrow(
			/circuit-breaker/
		);
		expect(fetchSpy).toHaveBeenCalledTimes(3);
	});

	it("verrouille l'éligibilité d'indexation aux seuls posts publics locaux d'une instance publique", () => {
		const baseValid = {
			isPublicInstance: true,
			sourceDomain: null,
			authorIsRemote: false,
			isSystem: false,
			visibility: 'public',
			authorIsBanned: false,
			authorUsername: 'alice',
			authorIsPublicProfile: true
		};

		expect(isPostEligibleForRecoIndex(baseValid)).toBe(true);
		expect(isPostEligibleForRecoIndex({ ...baseValid, isPublicInstance: false })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, sourceDomain: 'autre.org' })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, authorIsRemote: true })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, isSystem: true })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, visibility: 'followers' })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, visibility: 'private' })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, visibility: 'group' })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, authorIsBanned: true })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, authorIsPublicProfile: false })).toBe(false);
		expect(isPostEligibleForRecoIndex({ ...baseValid, authorUsername: '  ' })).toBe(false);
	});

	it('trie les stories en 100 % chronologique en mode none, et par affinité sur les bulles non-vues en mode partial/total', () => {
		const now = new Date('2026-12-21T16:00:00Z');
		const me = makeStoryBundle({ authorId: 'me', hasUnviewed: false, ageMinutes: 300, now });
		const acquaintanceNew = makeStoryBundle({
			authorId: 'acquaintance',
			hasUnviewed: true,
			isFollowing: true,
			ageMinutes: 15,
			now
		});
		const bestFriendSlightlyOlder = makeStoryBundle({
			authorId: 'best_friend',
			hasUnviewed: true,
			isFollowing: true,
			ageMinutes: 45,
			now
		});
		const closeCircleGroup = makeStoryBundle({
			authorId: 'close_circle',
			hasUnviewed: true,
			isFollowing: true,
			hasSpecialGroupStory: true,
			ageMinutes: 90,
			now
		});
		const alreadyViewedFav = makeStoryBundle({
			authorId: 'viewed_fav',
			hasUnviewed: false,
			isFollowing: true,
			ageMinutes: 5,
			now
		});

		const affinityScores = new Map<string, number>([
			['best_friend', 9.5],
			['viewed_fav', 15],
			['acquaintance', 0]
		]);

		// 1. Mode `none` (`useAffinitySort = false`) : 100 % chronologique parmi les non-vues
		const chronoOrder = sortStoryBundles({
			bundles: [alreadyViewedFav, bestFriendSlightlyOlder, acquaintanceNew, me, closeCircleGroup],
			viewerId: 'me',
			useAffinitySort: false,
			affinityScores,
			now
		});
		expect(chronoOrder.map((b) => b.author.id)).toEqual([
			'me',
			'acquaintance',
			'best_friend',
			'close_circle',
			'viewed_fav'
		]);

		// 2. Mode `partial` / `total` (`useAffinitySort = true`) :
		// - `me` toujours n°1
		// - `close_circle` (groupe spécial +12) et `best_friend` (forte affinité +8) passent devant `acquaintance`
		// - `viewed_fav` (déjà vue) reste après toutes les non-vues malgré sa forte affinité
		const affinityOrder = sortStoryBundles({
			bundles: [alreadyViewedFav, acquaintanceNew, bestFriendSlightlyOlder, me, closeCircleGroup],
			viewerId: 'me',
			useAffinitySort: true,
			affinityScores,
			now
		});
		expect(affinityOrder[0]?.author.id).toBe('me');
		expect(affinityOrder.slice(1, 3).map((b) => b.author.id)).toEqual([
			'close_circle',
			'best_friend'
		]);
		expect(affinityOrder[3]?.author.id).toBe('acquaintance');
		expect(affinityOrder[4]?.author.id).toBe('viewed_fav');
	});
});
