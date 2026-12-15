import { describe, it, expect, beforeEach } from 'vitest';
import { parseAndValidateRemoteActorCard, parseFederatedHandle } from './actorResolver';
import { computeNextRetryDate, OUTBOX_MAX_ATTEMPTS } from './outbox';
import { checkInboxRateLimit, resetInboxRateLimits } from './inbox';
import { computeRequestOriginPriority } from './follows';
import { resolveEffectiveCommentVisibility } from './comments';
import { shouldForceMessageRequest } from './dm';
import { parseEphemeralFederatedPostId } from './postDelivery';
import {
	generateInstanceKeyPair,
	signFederationRequest,
	verifyFederationSignature
} from './crypto';

describe('Federation Phase 3 (3A–3D) — actorResolver, outbox, inbox, priority, commentVisibility & DM anti-spam', () => {
	beforeEach(() => {
		resetInboxRateLimits();
	});

	it('parse correctement les handles fédérés valides', () => {
		expect(parseFederatedHandle('alice@ami.fr')).toEqual({
			username: 'alice',
			domain: 'ami.fr',
			fullHandle: 'alice@ami.fr'
		});
		expect(parseFederatedHandle('@Bob.42@Sub.Example.org')).toEqual({
			username: 'bob.42',
			domain: 'sub.example.org',
			fullHandle: 'bob.42@sub.example.org'
		});
		expect(parseFederatedHandle('charlie@localhost:5174')).toEqual({
			username: 'charlie',
			domain: 'localhost:5174',
			fullHandle: 'charlie@localhost:5174'
		});
	});

	it('rejette les chaînes qui ne sont pas des handles fédérés', () => {
		expect(parseFederatedHandle('alice')).toBeNull();
		expect(parseFederatedHandle('@alice')).toBeNull();
		expect(parseFederatedHandle('alice@invalide')).toBeNull();
		expect(parseFederatedHandle('a@b@c.fr')).toBeNull();
		expect(parseFederatedHandle('@domain.fr')).toBeNull();
	});

	it('bloque toute tentative de détournement inter-instances via remoteActorId (anti-hijacking)', () => {
		// Cas légitime : homeDomain et hôte de remoteActorId correspondent au domaine signataire
		const valid = parseAndValidateRemoteActorCard(
			{
				remoteActorId: 'http://localhost:4175/actors/user-123',
				username: 'bob_public',
				homeDomain: 'localhost:4175',
				name: 'Bob Public',
				isPublicProfile: true,
				requireFollowRequest: false
			},
			'localhost:4175'
		);
		expect(valid?.username).toBe('bob_public');
		expect(valid?.homeDomain).toBe('localhost:4175');

		// Attaque : evil.org signe avec son propre homeDomain mais cible le remoteActorId d'ami.org
		const hijackAttempt = parseAndValidateRemoteActorCard(
			{
				remoteActorId: 'https://ami.org/actors/victim-uuid',
				username: 'attacker',
				homeDomain: 'evil.org',
				name: 'Evil'
			},
			'evil.org'
		);
		expect(hijackAttempt).toBeNull();
	});

	it('parse correctement les identifiants éphémères fed:<domaine[:port]>:<uuid>', () => {
		expect(
			parseEphemeralFederatedPostId('fed:localhost:4175:550e8400-e29b-41d4-a716-446655440000')
		).toEqual({
			domain: 'localhost:4175',
			remotePostId: '550e8400-e29b-41d4-a716-446655440000'
		});
		expect(
			parseEphemeralFederatedPostId('fed:ail.sauce-et-ail.org:550e8400-e29b-41d4-a716-446655440000')
		).toEqual({
			domain: 'ail.sauce-et-ail.org',
			remotePostId: '550e8400-e29b-41d4-a716-446655440000'
		});
		expect(parseEphemeralFederatedPostId('550e8400-e29b-41d4-a716-446655440000')).toBeNull();
	});

	it('rejette strictement (.valid === false) une signature Ed25519 falsifiée ou signée par une autre clé', () => {
		const legitimateKeys = generateInstanceKeyPair();
		const attackerKeys = generateInstanceKeyPair();
		const rawBody = JSON.stringify({ eventId: '550e8400-e29b-41d4-a716-446655440000' });

		const forgedHeaders = signFederationRequest({
			senderDomain: 'ami.org',
			privateKeyPem: attackerKeys.privateKeyPem,
			method: 'POST',
			path: '/api/federation/inbox',
			rawBody
		});

		const check = verifyFederationSignature({
			publicKeyPem: legitimateKeys.publicKeyPem,
			method: 'POST',
			path: '/api/federation/inbox',
			rawBody,
			timestamp: forgedHeaders['x-sauce-timestamp'],
			signatureBase64: forgedHeaders['x-sauce-signature']
		});
		expect(check.valid).toBe(false);
	});

	it('calcule un backoff exponentiel puis retourne null au plafond de tentatives', () => {
		const base = new Date('2026-12-11T12:00:00.000Z');
		expect(computeNextRetryDate(1, base)?.getTime()).toBe(base.getTime() + 10_000);
		expect(computeNextRetryDate(2, base)?.getTime()).toBe(base.getTime() + 60_000);
		expect(computeNextRetryDate(3, base)?.getTime()).toBe(base.getTime() + 300_000);
		expect(computeNextRetryDate(4, base)?.getTime()).toBe(base.getTime() + 1_800_000);
		expect(computeNextRetryDate(OUTBOX_MAX_ATTEMPTS, base)).toBeNull();
	});

	it('applique un rate-limit plus strict aux instances externes (known) que aux instances amies (ally)', () => {
		const now = 1_700_000_000_000;
		for (let i = 0; i < 45; i++) {
			expect(checkInboxRateLimit('externe.org', false, now).allowed).toBe(true);
		}
		expect(checkInboxRateLimit('externe.org', false, now).allowed).toBe(false);

		// Une instance amie conserve un plafond plus élevé
		for (let i = 0; i < 100; i++) {
			expect(checkInboxRateLimit('amie.org', true, now).allowed).toBe(true);
		}

		// Réinitialisation après la fenêtre d'une minute
		expect(checkInboxRateLimit('externe.org', false, now + 61_000).allowed).toBe(true);
	});

	it('trie les demandes dans l’ordre strict : local (0) < instance amie (1) < instance externe (2)', () => {
		expect(computeRequestOriginPriority({ isRemote: false, isFriendInstance: false })).toBe(0);
		expect(computeRequestOriginPriority({ isRemote: true, isFriendInstance: true })).toBe(1);
		expect(computeRequestOriginPriority({ isRemote: true, isFriendInstance: false })).toBe(2);
	});

	it('résout correctement commentVisibility (inherit vs override explicite)', () => {
		expect(resolveEffectiveCommentVisibility('public', 'inherit')).toBe('public');
		expect(resolveEffectiveCommentVisibility('followers', 'inherit')).toBe('followers');
		expect(resolveEffectiveCommentVisibility('public', 'network')).toBe('network');
		expect(resolveEffectiveCommentVisibility('public', 'private')).toBe('private');
		expect(resolveEffectiveCommentVisibility('public', null)).toBe('public');
	});

	it('force la mise en demande de message pour une instance externe non amie tant que non acceptée', () => {
		expect(shouldForceMessageRequest({ isFriendInstance: false, existingStatus: null })).toBe(true);
		expect(shouldForceMessageRequest({ isFriendInstance: false, existingStatus: 'pending' })).toBe(
			true
		);
		expect(shouldForceMessageRequest({ isFriendInstance: false, existingStatus: 'accepted' })).toBe(
			false
		);
		expect(shouldForceMessageRequest({ isFriendInstance: true, existingStatus: null })).toBe(false);
	});
});
