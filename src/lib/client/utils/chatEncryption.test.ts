import { describe, it, expect } from 'vitest';
import {
	generateSecureChatKey,
	isValidChatKeyFormat,
	encryptChatMessage,
	decryptChatMessage
} from './chatEncryption.ts';

describe('chatEncryption (AES-256-GCM Zero-Knowledge)', () => {
	it('génère une clé aléatoire 256 bits valide de 64 caractères hexadécimaux', () => {
		const key1 = generateSecureChatKey();
		const key2 = generateSecureChatKey();

		expect(key1).toHaveLength(64);
		expect(isValidChatKeyFormat(key1)).toBe(true);
		expect(isValidChatKeyFormat(key2)).toBe(true);
		expect(key1).not.toBe(key2);
	});

	it('valide correctement le format de la clé', () => {
		expect(isValidChatKeyFormat('a'.repeat(64))).toBe(true);
		expect(isValidChatKeyFormat('0123456789abcdef'.repeat(4))).toBe(true);
		expect(isValidChatKeyFormat('trop-court')).toBe(false);
		expect(isValidChatKeyFormat('z'.repeat(64))).toBe(false);
		expect(isValidChatKeyFormat('')).toBe(false);
	});

	it('chiffre et déchiffre fidèlement un message avec emojis et accents', async () => {
		const key = generateSecureChatKey();
		const plaintext = 'Bonjour 👋 ! Ceci est un message très secret :émojis: accentué.';

		const ciphertext = await encryptChatMessage(plaintext, key);
		expect(ciphertext).not.toContain('Bonjour');
		expect(ciphertext.split(':')).toHaveLength(2);

		const decrypted = await decryptChatMessage(ciphertext, key);
		expect(decrypted).toBe(plaintext);
	});

	it('produit un vecteur d’initialisation (IV) aléatoire différent à chaque chiffrement', async () => {
		const key = generateSecureChatKey();
		const plaintext = 'Même texte clair';

		const c1 = await encryptChatMessage(plaintext, key);
		const c2 = await encryptChatMessage(plaintext, key);
		expect(c1).not.toBe(c2);

		expect(await decryptChatMessage(c1, key)).toBe(plaintext);
		expect(await decryptChatMessage(c2, key)).toBe(plaintext);
	});

	it('retourne null si la clé est incorrecte ou si le texte chiffré est altéré', async () => {
		const key1 = generateSecureChatKey();
		const key2 = generateSecureChatKey();
		const ciphertext = await encryptChatMessage('Message secret', key1);

		expect(await decryptChatMessage(ciphertext, key2)).toBeNull();
		expect(await decryptChatMessage('invalide', key1)).toBeNull();
		expect(await decryptChatMessage(`${ciphertext}A`, key1)).toBeNull();
	});
});
