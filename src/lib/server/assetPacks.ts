/**
 * @module server/assetPacks
 * @description Service serveur unifié pour tous les packs partageables (icônes, émojis, polices, filtres) :
 * bibliothèque utilisateur, activation (single/multi), likes, publication, défauts d'instance et push admin unique.
 */

import { db } from '$lib/server/db';
import { assetPacks, userAssetPacks, posts } from '$lib/server/db/schema';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { getAssetPackConfig, isAssetPackKind } from '$lib/assets/registry';
import type {
	AssetPackKind,
	AssetPackLibraryResponse,
	AssetPackPayloadMap,
	AssetPackSummary
} from '$lib/assets/types';
import { invalidateInstanceSettingsCache } from '$lib/server/instanceSettings';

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
		if (row.isActive) {
			activeIds.push(row.packId);
		}
		if (row.isDefaultDisabled) {
			disabledDefaultIds.push(row.packId);
		}
		if (row.isLiked) {
			likedIds.push(row.packId);
		}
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
 * Ajoute ou retire un pack de la bibliothèque personnelle de l'utilisateur.
 * Si un pack soft-deleted n'est plus utilisé par personne après retrait, il est purgé physiquement.
 */
export async function toggleSaveAssetPack(
	userId: string,
	kind: AssetPackKind,
	packId: string
): Promise<{ isSaved: boolean }> {
	const pack = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});
	if (!pack) {
		throw new AssetPackError('Pack introuvable.', 404);
	}

	const existing = await db.query.userAssetPacks.findFirst({
		where: and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId))
	});

	if (existing?.isSaved) {
		await db
			.update(userAssetPacks)
			.set({ isSaved: false, isActive: false, updatedAt: new Date() })
			.where(and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId)));

		if (pack.isDeletedByOwner && !pack.isInstanceDefault) {
			const stillUsed = await db.query.userAssetPacks.findFirst({
				where: and(
					eq(userAssetPacks.packId, packId),
					sql`(${userAssetPacks.isSaved} = true OR ${userAssetPacks.isActive} = true)`
				)
			});
			const linkedPost = await db.query.posts.findFirst({
				where: eq(posts.attachedPackId, packId),
				columns: { id: true }
			});
			if (!stillUsed && !linkedPost) {
				await db.delete(assetPacks).where(eq(assetPacks.id, packId));
			}
		}
		return { isSaved: false };
	}

	if (pack.isDeletedByOwner) {
		throw new AssetPackError(
			'Ce pack a été supprimé par son auteur et ne peut plus être ajouté.',
			404
		);
	}

	await db
		.insert(userAssetPacks)
		.values({
			userId,
			packId,
			isSaved: true,
			savedAt: new Date()
		})
		.onConflictDoUpdate({
			target: [userAssetPacks.userId, userAssetPacks.packId],
			set: { isSaved: true, savedAt: new Date(), updatedAt: new Date() }
		});

	return { isSaved: true };
}

/**
 * Active ou désactive un pack pour l'utilisateur en respectant activationMode (single vs multi).
 */
export async function toggleActivateAssetPack(
	userId: string,
	kind: AssetPackKind,
	packId: string,
	activate: boolean
): Promise<{ isActive: boolean; activeIds: string[] }> {
	const config = getAssetPackConfig(kind);
	const pack = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});
	if (!pack) {
		throw new AssetPackError('Pack introuvable.', 404);
	}

	await db.transaction(async (tx) => {
		if (activate) {
			if (config.activationMode === 'single') {
				await deactivateAllOfKindTx(tx, userId, kind);
			}
			await tx
				.insert(userAssetPacks)
				.values({
					userId,
					packId,
					isSaved: true,
					isActive: true,
					savedAt: new Date()
				})
				.onConflictDoUpdate({
					target: [userAssetPacks.userId, userAssetPacks.packId],
					set: { isSaved: true, isActive: true, updatedAt: new Date() }
				});
		} else {
			await tx
				.update(userAssetPacks)
				.set({ isActive: false, updatedAt: new Date() })
				.where(and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId)));
		}
	});

	const activeRows = await db.query.userAssetPacks.findMany({
		where: and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.isActive, true)),
		with: { pack: { columns: { id: true, kind: true } } }
	});
	const activeIds = activeRows.filter((r) => r.pack?.kind === kind).map((r) => r.packId);

	return { isActive: activate, activeIds };
}

/**
 * Bascule l'état "désactivé" d'un pack par défaut de l'instance pour cet utilisateur.
 */
export async function toggleDefaultPackDisabled(
	userId: string,
	kind: AssetPackKind,
	packId: string
): Promise<{ isDisabled: boolean }> {
	const pack = await db.query.assetPacks.findFirst({
		where: and(
			eq(assetPacks.id, packId),
			eq(assetPacks.kind, kind),
			eq(assetPacks.isInstanceDefault, true)
		)
	});
	if (!pack) {
		throw new AssetPackError("Pack par défaut d'instance introuvable.", 404);
	}

	const existing = await db.query.userAssetPacks.findFirst({
		where: and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId))
	});

	const nextDisabled = !(existing?.isDefaultDisabled ?? false);
	await db
		.insert(userAssetPacks)
		.values({
			userId,
			packId,
			isDefaultDisabled: nextDisabled
		})
		.onConflictDoUpdate({
			target: [userAssetPacks.userId, userAssetPacks.packId],
			set: { isDefaultDisabled: nextDisabled, updatedAt: new Date() }
		});

	return { isDisabled: nextDisabled };
}

/**
 * Bascule le like d'un utilisateur sur un pack et met à jour likesCount de façon atomique.
 */
export async function toggleLikeAssetPack(
	userId: string,
	kind: AssetPackKind,
	packId: string
): Promise<{ isLiked: boolean; likesCount: number }> {
	const pack = await db.query.assetPacks.findFirst({
		where: and(eq(assetPacks.id, packId), eq(assetPacks.kind, kind))
	});
	if (!pack || pack.isDeletedByOwner) {
		throw new AssetPackError('Pack introuvable.', 404);
	}

	const result = await db.transaction(async (tx) => {
		const existing = await tx.query.userAssetPacks.findFirst({
			where: and(eq(userAssetPacks.userId, userId), eq(userAssetPacks.packId, packId))
		});

		const nextLiked = !(existing?.isLiked ?? false);

		await tx
			.insert(userAssetPacks)
			.values({
				userId,
				packId,
				isLiked: nextLiked
			})
			.onConflictDoUpdate({
				target: [userAssetPacks.userId, userAssetPacks.packId],
				set: { isLiked: nextLiked, updatedAt: new Date() }
			});

		const delta = nextLiked ? 1 : -1;
		const [updated] = await tx
			.update(assetPacks)
			.set({
				likesCount: sql`GREATEST(0, ${assetPacks.likesCount} + ${delta})`
			})
			.where(eq(assetPacks.id, packId))
			.returning({ likesCount: assetPacks.likesCount });

		return {
			isLiked: nextLiked,
			likesCount: updated?.likesCount ?? 0
		};
	});

	if (pack.sourceDomain && pack.remotePackId) {
		const { sendFederatedAssetPackLikeEvent } =
			await import('$lib/server/federation/storyDelivery');
		void sendFederatedAssetPackLikeEvent({
			packId: pack.id,
			actorUserId: userId,
			liked: result.isLiked
		}).catch((err) => {
			console.warn('[AssetPacks] Erreur propagation AssetPackLike fédéré :', err);
		});
	}

	return result;
}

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

/**
 * Helper interne : désactive tous les packs d'un `kind` donné pour un utilisateur dans une transaction.
 */
async function deactivateAllOfKindTx(
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	tx: any,
	userId: string,
	kind: AssetPackKind
): Promise<void> {
	const sameKindPacks = await tx
		.select({ id: assetPacks.id })
		.from(assetPacks)
		.where(eq(assetPacks.kind, kind));
	const ids = sameKindPacks.map((r: { id: string }) => r.id);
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

/**
 * Helper pour extraire la liste plate des URLs médias référencées par tous les asset_packs en base.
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
