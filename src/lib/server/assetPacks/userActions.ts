/**
 * @module server/assetPacks/userActions
 * @description Interactions utilisateur sur les asset packs : sauvegarde en bibliothèque, activation (single/multi),
 * désactivation d'un pack par défaut et likes atomiques avec propagation fédérée.
 */

import { db } from '#lib/server/db/index.ts';
import { assetPacks, userAssetPacks, posts } from '#lib/server/db/schema/index.ts';
import { and, eq, sql } from 'drizzle-orm';
import { getAssetPackConfig } from '#lib/assets/registry.ts';
import type { AssetPackKind } from '#lib/assets/types.ts';
import { AssetPackError, deactivateAllOfKindTx } from './shared';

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
			await import('#lib/server/federation/storyDelivery.ts');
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
