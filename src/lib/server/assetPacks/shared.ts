/**
 * @module server/assetPacks/shared
 * @description Types d'erreur, validation du type de pack et helpers transactionnels internes partagés.
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks, userAssetPacks } from '#lib/server/db/schema/index.ts';
import { and, eq, inArray } from 'drizzle-orm';
import { isAssetPackKind } from '#lib/assets/registry.ts';
import type { AssetPackKind } from '#lib/assets/types.ts';

export type AssetPackTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class AssetPackError extends Error {
	status: number;
	constructor(message: string, status = 400) {
		super(message);
		this.name = 'AssetPackError';
		this.status = status;
	}
}

/**
 * Valide et retourne le type de pack ou lève une AssetPackError 400.
 */
export function assertAssetPackKind(raw: unknown): AssetPackKind {
	if (!isAssetPackKind(raw)) {
		throw new AssetPackError('Type de pack invalide.', 400);
	}
	return raw;
}

/**
 * Désactive tous les packs d'un `kind` donné pour un utilisateur au sein d'une transaction.
 */
export async function deactivateAllOfKindTx(
	tx: AssetPackTx,
	userId: string,
	kind: AssetPackKind
): Promise<void> {
	const sameKindPacks = await tx
		.select({ id: assetPacks.id })
		.from(assetPacks)
		.where(eq(assetPacks.kind, kind));
	const ids = sameKindPacks.map((r) => r.id);
	if (ids.length === 0) return;

	await tx
		.update(userAssetPacks)
		.set({ isActive: false, updatedAt: new Date() })
		.where(
			and(
				eq(userAssetPacks.userId, userId),
				inArray(userAssetPacks.packId, ids),
				eq(userAssetPacks.isActive, true)
			)
		);
}
