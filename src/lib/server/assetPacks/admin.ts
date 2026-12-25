/**
 * @module server/assetPacks/admin
 * @description Administration des packs par défaut d'instance, push unique aux membres existants et matérialisation fédérée.
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks } from '#lib/server/db/schema/index.ts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getAssetPackConfig } from '#lib/assets/registry.ts';
import type { AssetPackKind, AssetPackPayloadMap, AssetPackSummary } from '#lib/assets/types.ts';
import { invalidateInstanceSettingsCache } from '#lib/server/instance/instanceSettings.ts';
import { getAssetPackById } from './crud';
import { AssetPackError } from './shared';

/**
 * Liste tous les packs locaux disponibles pour l'administration d'un type donné.
 */
export async function adminListPacksForKind<K extends AssetPackKind>(
	kind: K
): Promise<AssetPackSummary<K>[]> {
	const rows = await db.query.assetPacks.findMany({
		where: and(
			eq(assetPacks.kind, kind),
			eq(assetPacks.isDeletedByOwner, false),
			sql`${assetPacks.sourceDomain} IS NULL`
		),
		with: {
			owner: { columns: { id: true, username: true, name: true, image: true } }
		},
		orderBy: [desc(assetPacks.isInstanceDefault), desc(assetPacks.createdAt)]
	});
	return rows as unknown as AssetPackSummary<K>[];
}

/**
 * Définit les packs par défaut de l'instance pour un type donné (respecte single vs multi).
 */
export async function adminSetDefaultPacks(
	kind: AssetPackKind,
	packIds: string[]
): Promise<{ defaultPackIds: string[] }> {
	const config = getAssetPackConfig(kind);
	const uniqueIds = [...new Set(packIds.filter((id) => typeof id === 'string' && id.trim()))];
	const effectiveIds = config.activationMode === 'single' ? uniqueIds.slice(0, 1) : uniqueIds;

	await db.transaction(async (tx) => {
		await tx.update(assetPacks).set({ isInstanceDefault: false }).where(eq(assetPacks.kind, kind));

		if (effectiveIds.length > 0) {
			await tx
				.update(assetPacks)
				.set({ isInstanceDefault: true, isPublished: true })
				.where(
					and(
						eq(assetPacks.kind, kind),
						inArray(assetPacks.id, effectiveIds),
						eq(assetPacks.isDeletedByOwner, false)
					)
				);
		}
	});

	invalidateInstanceSettingsCache();
	return { defaultPackIds: effectiveIds };
}

/**
 * Ajoute un pack une seule fois aux utilisateurs locaux existants (ON CONFLICT DO NOTHING).
 * En mode `single` (icônes), n'écrase jamais le thème actif (isSaved = true, isActive = false).
 * En mode `multi` (émojis, polices, filtres), ajoute et active le pack (isSaved = true, isActive = true).
 */
export async function adminPushPackToExistingUsers(
	kind: AssetPackKind,
	packId: string
): Promise<{ pushedCount: number }> {
	const config = getAssetPackConfig(kind);
	const pack = await db.query.assetPacks.findFirst({
		where: and(
			eq(assetPacks.id, packId),
			eq(assetPacks.kind, kind),
			eq(assetPacks.isDeletedByOwner, false)
		)
	});
	if (!pack) {
		throw new AssetPackError('Pack introuvable.', 404);
	}

	const shouldActivate = config.activationMode === 'multi';
	const now = new Date();

	const inserted = await db.execute(sql`
		INSERT INTO user_asset_packs (user_id, pack_id, is_saved, is_active, admin_pushed_at, saved_at, updated_at)
		SELECT id, ${packId}::uuid, true, ${shouldActivate}, ${now}, ${now}, ${now}
		FROM "user"
		WHERE is_remote = false AND is_banned = false
		ON CONFLICT (user_id, pack_id) DO NOTHING
		RETURNING user_id
	`);

	return { pushedCount: Array.isArray(inserted) ? inserted.length : 0 };
}

/**
 * Matérialise ou met à jour un pack distant (fédéré) dans la base locale.
 */
export async function upsertRemoteAssetPack<K extends AssetPackKind>(params: {
	sourceDomain: string;
	remotePackId: string;
	ownerId: string;
	kind: K;
	name: string;
	description?: string | null;
	payload: AssetPackPayloadMap[K];
}): Promise<AssetPackSummary<K>> {
	const config = getAssetPackConfig(params.kind);
	const validatedPayload = config.validatePayload(params.payload);

	const existing = await db.query.assetPacks.findFirst({
		where: and(
			eq(assetPacks.sourceDomain, params.sourceDomain),
			eq(assetPacks.remotePackId, params.remotePackId)
		)
	});

	if (existing) {
		await db
			.update(assetPacks)
			.set({
				name: params.name.trim().slice(0, 50) || existing.name,
				description: params.description?.trim().slice(0, 300) ?? null,
				payload: validatedPayload,
				isPublished: true,
				isDeletedByOwner: false
			})
			.where(eq(assetPacks.id, existing.id));
		return (await getAssetPackById(existing.id, params.kind)) as AssetPackSummary<K>;
	}

	const [created] = await db
		.insert(assetPacks)
		.values({
			kind: params.kind,
			ownerId: params.ownerId,
			name: params.name.trim().slice(0, 50) || 'Pack distant',
			description: params.description?.trim().slice(0, 300) ?? null,
			payload: validatedPayload,
			isPublished: true,
			sourceDomain: params.sourceDomain,
			remotePackId: params.remotePackId
		})
		.returning();

	return (await getAssetPackById(created.id, params.kind)) as AssetPackSummary<K>;
}
