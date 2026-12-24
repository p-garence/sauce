import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, it, expect } from 'vitest';
import { generateInstanceKeyPair } from './crypto';
import {
	signMoveTargetToken,
	verifyMoveTargetToken,
	type MoveTargetTokenPayload
} from './accountMove';
import { validateTarArchiveSafety } from '#lib/server/accountMigration/archive.ts';

const execFileAsync = promisify(execFile);

describe('Account Migration — MoveTargetToken (Ed25519) & Tar Safety', () => {
	const keyPairB = generateInstanceKeyPair();
	const keyPairAttacker = generateInstanceKeyPair();

	const validPayload: MoveTargetTokenPayload = {
		version: '1.0',
		fromHandle: 'alice@instance-a.org',
		toHandle: 'alice_new@instance-b.org',
		toDomain: 'instance-b.org',
		toActorId: 'https://instance-b.org/actors/u-123',
		issuedAt: new Date(Date.now() - 1000).toISOString(),
		expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString()
	};

	it('valide un MoveTargetToken signé par la clé privée de l’instance cible B', () => {
		const token = signMoveTargetToken(validPayload, keyPairB.privateKeyPem);
		const res = verifyMoveTargetToken({
			token,
			publicKeyPem: keyPairB.publicKeyPem,
			expectedFromHandle: 'alice@instance-a.org',
			expectedToHandle: 'alice_new@instance-b.org'
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.payload.toActorId).toBe(validPayload.toActorId);
		}
	});

	it('rejette un jeton signé par une mauvaise clé (anti-spoofing)', () => {
		const forged = signMoveTargetToken(validPayload, keyPairAttacker.privateKeyPem);
		const res = verifyMoveTargetToken({
			token: forged,
			publicKeyPem: keyPairB.publicKeyPem,
			expectedFromHandle: 'alice@instance-a.org',
			expectedToHandle: 'alice_new@instance-b.org'
		});
		expect(res.ok).toBe(false);
	});

	it('rejette un jeton expiré ou destiné à un autre handle', () => {
		const expiredToken = signMoveTargetToken(
			{ ...validPayload, expiresAt: new Date(Date.now() - 10_000).toISOString() },
			keyPairB.privateKeyPem
		);
		expect(
			verifyMoveTargetToken({
				token: expiredToken,
				publicKeyPem: keyPairB.publicKeyPem,
				expectedFromHandle: 'alice@instance-a.org',
				expectedToHandle: 'alice_new@instance-b.org'
			}).ok
		).toBe(false);

		const validToken = signMoveTargetToken(validPayload, keyPairB.privateKeyPem);
		expect(
			verifyMoveTargetToken({
				token: validToken,
				publicKeyPem: keyPairB.publicKeyPem,
				expectedFromHandle: 'bob@instance-a.org',
				expectedToHandle: 'alice_new@instance-b.org'
			}).ok
		).toBe(false);
	});

	it('rejette une archive .tar.gz contenant un lien symbolique (anti-symlink)', async () => {
		const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-tar-test-'));
		const archivePath = path.join(tmpDir, 'evil.tar.gz');
		try {
			await fs.writeFile(path.join(tmpDir, 'manifest.json'), '{}', 'utf8');
			await fs.symlink('/etc/passwd', path.join(tmpDir, 'leak'));
			await execFileAsync('tar', ['-czf', archivePath, '-C', tmpDir, 'manifest.json', 'leak']);
			await expect(validateTarArchiveSafety(archivePath)).rejects.toThrow();
		} finally {
			await fs.rm(tmpDir, { recursive: true, force: true });
		}
	});
});
