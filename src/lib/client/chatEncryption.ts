/**
 * @module client/chatEncryption
 * @description Moteur cryptographique côté client (Zero-Knowledge) basé sur Web Crypto API (AES-256-GCM)
 * et gestion locale des clés de déchiffrement dans localStorage.
 */

import { browser } from '$app/environment';

const STORAGE_PREFIX = 'secret_chat_key_';

/**
 * Génère une clé cryptographique aléatoire forte de 256 bits (64 caractères hexadécimaux).
 */
export function generateSecureChatKey(): string {
	const bytes = new Uint8Array(32);
	crypto.getRandomValues(bytes);
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

/**
 * Vérifie qu'une chaîne correspond strictement à une clé de 256 bits (64 caractères hexadécimaux).
 */
export function isValidChatKeyFormat(key: string): boolean {
	return /^[0-9a-fA-F]{64}$/.test(key.trim());
}

/**
 * Récupère la clé de chiffrement d'un chat depuis le localStorage de l'appareil.
 */
export function getStoredChatKey(chatId: string): string | null {
	if (!browser) return null;
	try {
		const raw = localStorage.getItem(`${STORAGE_PREFIX}${chatId}`);
		if (raw && isValidChatKeyFormat(raw)) {
			return raw.trim().toLowerCase();
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * Enregistre la clé de chiffrement d'un chat dans le localStorage de l'appareil.
 */
export function setStoredChatKey(chatId: string, key: string): boolean {
	if (!browser) return false;
	const cleaned = key.trim().toLowerCase();
	if (!isValidChatKeyFormat(cleaned)) return false;
	try {
		localStorage.setItem(`${STORAGE_PREFIX}${chatId}`, cleaned);
		return true;
	} catch {
		return false;
	}
}

/**
 * Supprime la clé de chiffrement d'un chat du localStorage de cet appareil.
 */
export function removeStoredChatKey(chatId: string): void {
	if (!browser) return;
	try {
		localStorage.removeItem(`${STORAGE_PREFIX}${chatId}`);
	} catch {
		// Ignorer les erreurs d'accès au stockage
	}
}

/**
 * Retourne le message de confirmation approprié avant la suppression d'une discussion (classique ou chiffrée).
 */
export function getDeleteChatConfirmMessage(isEncrypted: boolean): string {
	if (!isEncrypted) {
		return 'Voulez-vous vraiment effacer cette conversation de votre côté ?';
	}
	return (
		'Voulez-vous vraiment supprimer cette discussion chiffrée de votre côté ?\n\n' +
		'• La clé de déchiffrement sera également supprimée de votre appareil.\n' +
		'• Rappel : votre correspondant détient toujours la clé sur son appareil et conserve les messages de son côté.'
	);
}

function hexToBytes(hex: string): Uint8Array {
	const clean = hex.trim();
	const bytes = new Uint8Array(clean.length / 2);
	for (let i = 0; i < clean.length; i += 2) {
		bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
	}
	return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.byteLength; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function importAesKey(hexKey: string): Promise<CryptoKey> {
	const rawBytes = hexToBytes(hexKey);
	return crypto.subtle.importKey(
		'raw',
		rawBytes.buffer as ArrayBuffer,
		{ name: 'AES-GCM' },
		false,
		['encrypt', 'decrypt']
	);
}

/**
 * Chiffre un message texte en clair avec AES-256-GCM.
 * Retourne une chaîne au format "<iv_base64>:<ciphertext_base64>".
 */
export async function encryptChatMessage(plaintext: string, hexKey: string): Promise<string> {
	const key = await importAesKey(hexKey);
	const iv = new Uint8Array(12);
	crypto.getRandomValues(iv);

	const encoded = new TextEncoder().encode(plaintext);
	const cipherBuffer = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
		key,
		encoded.buffer as ArrayBuffer
	);

	const ivB64 = bytesToBase64(iv);
	const cipherB64 = bytesToBase64(new Uint8Array(cipherBuffer));
	return `${ivB64}:${cipherB64}`;
}

/**
 * Déchiffre un payload AES-256-GCM au format "<iv_base64>:<ciphertext_base64>".
 * Retourne le texte en clair, ou null si la clé est absente/invalide ou le format incompatible.
 */
export async function decryptChatMessage(
	payload: string,
	hexKey: string | null
): Promise<string | null> {
	if (payload === '[deleted]') return '[deleted]';
	if (!hexKey || !isValidChatKeyFormat(hexKey)) return null;

	const sepIndex = payload.indexOf(':');
	if (sepIndex <= 0 || sepIndex === payload.length - 1) return null;

	const ivB64 = payload.slice(0, sepIndex);
	const cipherB64 = payload.slice(sepIndex + 1);

	try {
		const iv = base64ToBytes(ivB64);
		if (iv.byteLength !== 12) return null;
		const cipherBytes = base64ToBytes(cipherB64);
		const key = await importAesKey(hexKey);

		const plainBuffer = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
			key,
			cipherBytes.buffer as ArrayBuffer
		);

		return new TextDecoder().decode(plainBuffer);
	} catch {
		return null;
	}
}
