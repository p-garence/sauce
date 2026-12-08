import { describe, it, expect } from 'vitest';
import {
	computeKeyFingerprint,
	generateInstanceKeyPair,
	signFederationRequest,
	verifyFederationSignature
} from './crypto';
import { assertSafeRemoteDomain, isPrivateIpAddress, normalizeInstanceDomain } from './network';

describe('federation/crypto', () => {
	it('génère une paire Ed25519 valide et une empreinte SHA-256 formatée', () => {
		const pair = generateInstanceKeyPair();
		expect(pair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
		expect(pair.privateKeyPem).toContain('BEGIN PRIVATE KEY');

		const fp = computeKeyFingerprint(pair.publicKeyPem);
		expect(fp).toMatch(/^[0-9A-F]{4}(:[0-9A-F]{4}){7}$/);
	});

	it('signe et vérifie une requête HTTP de fédération valide', () => {
		const pair = generateInstanceKeyPair();
		const body = JSON.stringify({ fromDomain: 'famille.example.org' });
		const timestamp = '2026-12-07T22:00:00.000Z';

		const headers = signFederationRequest({
			senderDomain: 'famille.example.org',
			privateKeyPem: pair.privateKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			rawBody: body,
			timestamp
		});

		const check = verifyFederationSignature({
			publicKeyPem: pair.publicKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			timestamp: headers['x-sauce-timestamp'],
			signatureBase64: headers['x-sauce-signature'],
			rawBody: body,
			nowMs: Date.parse('2026-12-07T22:02:00.000Z')
		});

		expect(check).toEqual({ valid: true });
	});

	it('rejette une signature si le corps est altéré ou la clé différente', () => {
		const pairA = generateInstanceKeyPair();
		const pairB = generateInstanceKeyPair();
		const timestamp = '2026-12-07T22:00:00.000Z';

		const headers = signFederationRequest({
			senderDomain: 'a.example.org',
			privateKeyPem: pairA.privateKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			rawBody: '{"fromDomain":"a.example.org"}',
			timestamp
		});

		const tamperedBody = verifyFederationSignature({
			publicKeyPem: pairA.publicKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			timestamp: headers['x-sauce-timestamp'],
			signatureBase64: headers['x-sauce-signature'],
			rawBody: '{"fromDomain":"evil.example.org"}',
			nowMs: Date.parse(timestamp)
		});
		expect(tamperedBody.valid).toBe(false);

		const wrongKey = verifyFederationSignature({
			publicKeyPem: pairB.publicKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			timestamp: headers['x-sauce-timestamp'],
			signatureBase64: headers['x-sauce-signature'],
			rawBody: '{"fromDomain":"a.example.org"}',
			nowMs: Date.parse(timestamp)
		});
		expect(wrongKey.valid).toBe(false);
	});

	it('rejette une signature expirée (hors fenêtre ±5 min)', () => {
		const pair = generateInstanceKeyPair();
		const timestamp = '2026-12-07T22:00:00.000Z';
		const rawBody = '{}';

		const headers = signFederationRequest({
			senderDomain: 'a.example.org',
			privateKeyPem: pair.privateKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			rawBody,
			timestamp
		});

		const expired = verifyFederationSignature({
			publicKeyPem: pair.publicKeyPem,
			method: 'POST',
			path: '/api/federation/friend-request',
			timestamp: headers['x-sauce-timestamp'],
			signatureBase64: headers['x-sauce-signature'],
			rawBody,
			nowMs: Date.parse('2026-12-07T22:06:00.000Z')
		});
		expect(expired.valid).toBe(false);
		expect(expired.reason).toContain('expirée');
	});
});

describe('federation/network (normalisation & SSRF)', () => {
	it('normalise correctement un domaine', () => {
		expect(normalizeInstanceDomain('  HTTPS://Amis.Exemple.FR/path ')).toBe('amis.exemple.fr');
		expect(normalizeInstanceDomain('http://localhost:5174/')).toBe('localhost:5174');
		expect(() => normalizeInstanceDomain('   ')).toThrow();
		expect(() => normalizeInstanceDomain('bad domain.fr')).toThrow();
	});

	it('détecte les IP privées / locales (anti-SSRF)', () => {
		expect(isPrivateIpAddress('127.0.0.1')).toBe(true);
		expect(isPrivateIpAddress('10.0.0.5')).toBe(true);
		expect(isPrivateIpAddress('192.168.1.42')).toBe(true);
		expect(isPrivateIpAddress('169.254.169.254')).toBe(true);
		expect(isPrivateIpAddress('::1')).toBe(true);
		expect(isPrivateIpAddress('8.8.8.8')).toBe(false);
	});

	it('bloque les domaines locaux par défaut mais les autorise si allowLocal = true', async () => {
		await expect(assertSafeRemoteDomain('localhost:5174', { allowLocal: false })).rejects.toThrow(
			/SSRF/
		);
		await expect(assertSafeRemoteDomain('127.0.0.1:5174', { allowLocal: false })).rejects.toThrow(
			/SSRF/
		);
		await expect(
			assertSafeRemoteDomain('localhost:5174', { allowLocal: true })
		).resolves.toBeUndefined();
	});
});
