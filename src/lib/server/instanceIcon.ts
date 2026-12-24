/**
 * @module server/instanceIcon
 * @description Gestion de l'icône personnalisée de l'instance (génération 512x512, 192x192 et 180x180 PNG pour le logo, le favicon et la PWA).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { UPLOAD_DIR } from '#lib/server/media/config.ts';
import { invalidateStorageUsageCache } from '#lib/server/media/instanceQuota.ts';

export const INSTANCE_ICON_FILES = [
	'instance-icon-512.png',
	'instance-icon-192.png',
	'instance-icon-180.png'
] as const;

const INSTANCE_ICON_SET = new Set<string>(INSTANCE_ICON_FILES);
const MAX_ICON_SIZE_BYTES = 5 * 1024 * 1024; // 5 Mo

export function isInstanceIconFilename(filename: string): boolean {
	return INSTANCE_ICON_SET.has(path.basename(filename));
}

/**
 * Redimensionne et enregistre l'icône de l'instance en 3 tailles PNG (512, 192, 180) dans `UPLOAD_DIR`.
 * Retourne l'URL principale avec paramètre de versionning anti-cache.
 */
export async function saveInstanceIcon(file: File): Promise<string> {
	if (!file || file.size === 0) {
		throw new Error('Fichier icône vide.');
	}
	if (file.size > MAX_ICON_SIZE_BYTES) {
		throw new Error("L'icône ne doit pas dépasser 5 Mo.");
	}
	if (file.type && !file.type.startsWith('image/')) {
		throw new Error("L'icône doit être une image (PNG, JPG, WebP ou SVG).");
	}

	const inputBuffer = Buffer.from(await file.arrayBuffer());
	await fs.mkdir(UPLOAD_DIR, { recursive: true });

	const sizes: Array<{ size: number; filename: (typeof INSTANCE_ICON_FILES)[number] }> = [
		{ size: 512, filename: 'instance-icon-512.png' },
		{ size: 192, filename: 'instance-icon-192.png' },
		{ size: 180, filename: 'instance-icon-180.png' }
	];

	await Promise.all(
		sizes.map(async ({ size, filename }) => {
			const outBuffer = await sharp(inputBuffer)
				.resize(size, size, { fit: 'cover', position: 'centre' })
				.png({ compressionLevel: 9 })
				.toBuffer();
			await fs.writeFile(path.join(UPLOAD_DIR, filename), outBuffer);
		})
	);

	invalidateStorageUsageCache();
	return `/media/instance-icon-512.png?v=${Date.now()}`;
}

/**
 * Supprime les fichiers d'icône personnalisée de l'instance du disque.
 */
export async function removeInstanceIcon(): Promise<void> {
	await Promise.all(
		INSTANCE_ICON_FILES.map(async (filename) => {
			await fs.unlink(path.join(UPLOAD_DIR, filename)).catch(() => {});
		})
	);
	invalidateStorageUsageCache();
}
