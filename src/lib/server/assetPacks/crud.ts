/**
 * @module server/assetPacks/crud
 * @description Lecture de bibliothèque, consultation des packs actifs et opérations CRUD locales sur les asset packs.
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks, userAssetPacks, posts } from '#lib/server/db/schema/index.ts';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { getAssetPackConfig } from '#lib/assets/registry.ts';
import type {
	AssetPackKind,
	AssetPackLibraryResponse,
	AssetPackSummary
} from '#lib/assets/types.ts';
import { AssetPackError, deactivateAllOfKindTx } from './shared';

/**
 * Récupère un pack par son identifiant (et optionnellement son type).
 */
export async function getAssetPackById<K extends AssetPackKind>(
	id: string,
	kind?: K
): Promise<AssetPackSummary<K> | null> {
	const condition = kind
		? and(eq(assetPacks.id, id), eq(assetPacks.kind, kind))
		: eq(assetPacks.id, id);

	const row = await db.query.assetPacks.findFirst({
		where: condition,
		with: {
			owner: {
				columns: { id: true, username: true, name: true, image: true }
			}
		}
	});

	return (row as unknown as AssetPackSummary<K>) ?? null;
}

/**
 * Retourne la bibliothèque complète d'un utilisateur pour un type de pack donné :
 * packs créés, packs sauvegardés, packs par défaut de l'instance et états utilisateur.
 */
export async function getUserPackLibrary<K extends AssetPackKind>(
	userId: string,
	kind: K
): Promise<AssetPackLibraryResponse<K>> {
	const [owned, instanceDefaults, userRows] = await Promise.all([
		db.query.assetPacks.findMany({
			where: and(
				eq(assetPacks.kind, kind),
				eq(assetPacks.ownerId, userId),
				eq(assetPacks.isDeletedByOwner, false)
			),
			with: {
				owner: { columns: { id: true, username: true, name: true, image: true } }
			},
			orderBy: [desc(assetPacks.createdAt)]
		}),
		db.query.assetPacks.findMany({
			where: and(
				eq(assetPacks.kind, kind),
				eq(assetPacks.isInstanceDefault, true),
				eq(assetPacks.isDeletedByOwner, false)
			),
			with: {
				owner: { columns: { id: true, username: true, name: true, image: true } }
			},
			orderBy: [desc(assetPacks.createdAt)]
		}),
		db.query.userAssetPacks.findMany({
			where: eq(userAssetPacks.userId, userId),
			with: {
				pack: {
					with: {
						owner: { columns: { id: true, username: true, name: true, image: true } }
					}
				}
			},
			orderBy: [desc(userAssetPacks.savedAt)]
		})
	]);

	const kindRows = userRows.filter((r) => r.pack && r.pack.kind === kind);
	const saved: AssetPackSummary<K>[] = [];
	const activeIds: string[] = [];
	const disabledDefaultIds: string[] = [];
	const likedIds: string[] = [];

	for (const row of kindRows) {
		if (!row.pack) continue;
		if (row.isSaved && row.pack.ownerId !== userId) {
			saved.push(row.pack as unknown as AssetPackSummary<K>);
		}
		if (row.isActive) activeIds.push(row.packId);
		if (row.isDefaultDisabled) disabledDefaultIds.push(row.packId);
		if (row.isLiked) likedIds.push(row.packId);
	}

	return {
		kind,
		owned: owned as unknown as AssetPackSummary<K>[],
		saved,
		instanceDefaults: instanceDefaults as unknown as AssetPackSummary<K>[],
		activeIds,
		disabledDefaultIds,
		likedIds
	};
}

/**
 * Retourne les packs effectifs actifs pour un utilisateur (packs activés + défauts d'instance non désactivés).
 */
export async function getActivePacksForUser<K extends AssetPackKind>(
	userId: string,
	kind: K
): Promise<AssetPackSummary<K>[]> {
	const [userRows, instanceDefaults] = await Promise.all([
		db.query.userAssetPacks.findMany({
			where: eq(userAssetPacks.userId, userId),
			with: {
				pack: {
					with: {
						owner: { columns: { id: true, username: true, name: true, image: true } }
					}
				}
			}
		}),
		db.query.assetPacks.findMany({
			where: and(
				eq(assetPacks.kind, kind),
				eq(assetPacks.isInstanceDefault, true),
				eq(assetPacks.isDeletedByOwner, false)
			),
			with: {
				owner: { columns: { id: true, username: true, name: true, image: true } }
			}
		})
	]);

	const config = getAssetPackConfig(kind);
	const disabledIds = new Set<string>();
	const explicitActive: AssetPackSummary<K>[] = [];

	for (const row of userRows) {
		if (!row.pack || row.pack.kind !== kind) continue;
		if (row.isDefaultDisabled) disabledIds.add(row.packId);
		if (row.isActive) explicitActive.push(row.pack as unknown as AssetPackSummary<K>);
	}

	if (config.activationMode === 'single') {
		if (explicitActive.length > 0) return [explicitActive[0]];
		const enabledDefault = instanceDefaults.find((p) => !disabledIds.has(p.id));
		return enabledDefault ? [enabledDefault as unknown as AssetPackSummary<K>] : [];
	}

	const map = new Map<string, AssetPackSummary<K>>();
	for (const p of instanceDefaults) {
		if (!disabledIds.has(p.id)) {
			map.set(p.id, p as unknown as AssetPackSummary<K>);
		}
	}
	for (const p of explicitActive) {
		map.set(p.id, p);
	}
	return [...map.values()];
}

/**
 * Crée un nouveau pack local pour l'utilisateur et l'active immédiatement.
 */
export async function createAssetPack<K extends AssetPackKind>(
	userId: string,
	kind: K,
	input: { name: string; description?: string | null; payload: unknown }
): Promise<AssetPackSummary<K>> {
	const config = getAssetPackConfig(kind);
	const name = (input.name || '').trim();
	if (name.length < 2 || name.length > 50) {
		throw new AssetPackError('Le nom du pack doit contenir entre 2 et 50 caractères.', 400);
	}
	const description = input.description?.trim().slice(0, 300) || null;
	const validatedPayload = config.validatePayload(input.payload);
	if (config.countItems(validatedPayload) === 0) {
		throw new AssetPackError(`Le pack doit contenir au moins un(e) ${config.itemLabel}.`, 400);
	}

	const created = await db.transaction(async (tx) => {
		const [pack] = await tx
			.insert(assetPacks)
			.values({
				kind,
				ownerId: userId,
				name,
				description,
				payload: validatedPayload
			})
			.returning();

		if (config.activationMode === 'single') {
			await deactivateAllOfKindTx(tx, userId, kind);
		}

		await tx
			.insert(userAssetPacks)
			.values({
				userId,
				packId: pack.id,
				isSaved: true,
				isActive: true,
				savedAt: new Date()
			})
			.onConflictDoUpdate({
				target: [userAssetPacks.userId, userAssetPacks.packId],
				set: { isSaved: true, isActive: true, updatedAt: new Date() }
			});

		return pack;
	});

	return (await getAssetPackById(created.id, kind)) as AssetPackSummary<K>;
}

/**
 * Met à jour un pack local appartenant à l'utilisateur (refuse les packs distants).
 */
export async function updateAssetPack<K extends AssetPackKind>(
	userId: string,
	kind: K,
	packId: string,
	input: { name?: string; description?: string | null; payload?: unknown }
): Promise<AssetPackSummary<K>> {
	const config = getAssetPackConfig(kind);
	const existing = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});

	if (!existing || existing.isDeletedByOwner) {
		throw new AssetPackError('Pack introuvable.', 404);
	}
	if (existing.sourceDomain !== null || existing.ownerId !== userId) {
		throw new AssetPackError('Vous ne pouvez pas modifier ce pack.', 403);
	}

	const updates: Partial<typeof assetPacks.$inferInsert> = {};
	if (input.name !== undefined) {
		const trimmed = input.name.trim();
		if (trimmed.length < 2 || trimmed.length > 50) {
			throw new AssetPackError('Le nom du pack doit contenir entre 2 et 50 caractères.', 400);
		}
		updates.name = trimmed;
	}
	if (input.description !== undefined) {
		updates.description = input.description?.trim().slice(0, 300) || null;
	}
	if (input.payload !== undefined) {
		const validatedPayload = config.validatePayload(input.payload);
		if (config.countItems(validatedPayload) === 0) {
			throw new AssetPackError(`Le pack doit contenir au moins un(e) ${config.itemLabel}.`, 400);
		}
		updates.payload = validatedPayload;
	}

	if (Object.keys(updates).length > 0) {
		await db.update(assetPacks).set(updates).where(eq(assetPacks.id, packId));
	}

	return (await getAssetPackById(packId, kind)) as AssetPackSummary<K>;
}

/**
 * Supprime un pack local appartenant à l'utilisateur.
 * Effectue un soft-delete si d'autres utilisateurs l'utilisent ou s'il est attaché à une publication.
 */
export async function deleteAssetPack(
	userId: string,
	kind: AssetPackKind,
	packId: string
): Promise<{ softDeleted: boolean }> {
	const existing = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});
	if (!existing) {
		throw new AssetPackError('Pack introuvable.', 404);
	}
	if (existing.sourceDomain !== null || existing.ownerId !== userId) {
		throw new AssetPackError('Vous ne pouvez pas supprimer ce pack.', 403);
	}

	await db
		.delete(userAssetPacks)
		.where(and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId)));

	const [otherUsers, linkedPost] = await Promise.all([
		db.query.userAssetPacks.findFirst({
			where: and(
				eq(userAssetPacks.packId, packId),
				ne(userAssetPacks.userId, userId),
				sql`(${userAssetPacks.isSaved} = true OR ${userAssetPacks.isActive} = true)`
			)
		}),
		db.query.posts.findFirst({
			where: eq(posts.attachedPackId, packId),
			columns: { id: true }
		})
	]);

	if (otherUsers || linkedPost || existing.isInstanceDefault) {
		await db
			.update(assetPacks)
			.set({ isDeletedByOwner: true, isPublished: false })
			.where(eq(assetPacks.id, packId));
		return { softDeleted: true };
	}

	await db.delete(assetPacks).where(eq(assetPacks.id, packId));
	return { softDeleted: false };
}

/**
 * Marque un pack local comme publié pour le partage public.
 */
export async function publishAssetPack(
	userId: string,
	kind: AssetPackKind,
	packId: string
): Promise<AssetPackSummary> {
	const existing = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});
	if (!existing || existing.isDeletedByOwner) {
		throw new AssetPackError('Pack introuvable.', 404);
	}
	if (existing.sourceDomain !== null || existing.ownerId !== userId) {
		throw new AssetPackError('Vous ne pouvez pas publier ce pack.', 403);
	}

	await db.update(assetPacks).set({ isPublished: true }).where(eq(assetPacks.id, packId));
	return (await getAssetPackById(packId, kind)) as AssetPackSummary;
}

/**
 * Liste tous les packs locaux non supprimés appartenant à un utilisateur (ex. pour le sélecteur de publication).
 */
export async function listUserOwnedAssetPacks(userId: string): Promise<AssetPackSummary[]> {
	const rows = await db.query.assetPacks.findMany({
		where: and(
			eq(assetPacks.ownerId, userId),
			eq(assetPacks.isDeletedByOwner, false),
			sql`${assetPacks.sourceDomain} IS NULL`
		),
		with: {
			owner: { columns: { id: true, username: true, name: true, image: true } }
		},
		orderBy: [desc(assetPacks.createdAt)]
	});
	return rows as unknown as AssetPackSummary[];
}

/**
 * Récupère un pack local appartenant à un utilisateur par son ID.
 */
export async function getOwnedAssetPackById(
	packId: string,
	userId: string
): Promise<AssetPackSummary | null> {
	const row = await db.query.assetPacks.findFirst({
		where: and(
			eq(assetPacks.id, packId),
			eq(assetPacks.ownerId, userId),
			eq(assetPacks.isDeletedByOwner, false),
			sql`${assetPacks.sourceDomain} IS NULL`
		),
		with: {
			owner: { columns: { id: true, username: true, name: true, image: true } }
		}
	});
	return (row as unknown as AssetPackSummary) ?? null;
}
