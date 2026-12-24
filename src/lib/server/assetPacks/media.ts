/**
 * @module server/assetPacks/media
 * @description Helpers médias liés aux asset packs (protection anti-orphelins, contrôle d'accès /media/ et quotas disque).
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks } from '#lib/server/db/schema/index.ts';
import { and, eq, sql } from 'drizzle-orm';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';

/**
 * Extrait la liste plate des URLs médias référencées par tous les asset_packs en base.
 */
export async function listAllAssetPackMediaUrls(): Promise<string[]> {
	const rows = await db
		.select({ kind: assetPacks.kind, payload: assetPacks.payload })
		.from(assetPacks);
	const urls: string[] = [];
	for (const row of rows) {
		if (!isAssetPackKind(row.kind)) continue;
		const cfg = getAssetPackConfig(row.kind);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		urls.push(...cfg.extractMediaUrls(row.payload as any));
	}
	return urls;
}

/**
 * Recherche un pack contenant un nom de fichier média donné (pour le contrôle d'accès /media/).
 */
export async function findAssetPackByMediaFilename(filename: string): Promise<{
	id: string;
	ownerId: string;
	isPublished: boolean;
	isInstanceDefault: boolean;
} | null> {
	const [row] = await db
		.select({
			id: assetPacks.id,
			ownerId: assetPacks.ownerId,
			isPublished: assetPacks.isPublished,
			isInstanceDefault: assetPacks.isInstanceDefault
		})
		.from(assetPacks)
		.where(sql`${assetPacks.payload}::text LIKE ${'%' + filename + '%'}`)
		.limit(1);

	return row ?? null;
}

/**
 * Liste les packs locaux d'un utilisateur pour le calcul d'espace disque (storage).
 */
export async function listUserAssetPacksForStorage(userId: string) {
	return db.query.assetPacks.findMany({
		where: and(eq(assetPacks.ownerId, userId), sql`${assetPacks.sourceDomain} IS NULL`)
	});
}
