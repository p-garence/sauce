import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import {
	user as userTable,
	assetPacks,
	userAssetPacks,
	posts
} from '#lib/server/db/schema/index.ts';
import { eq, inArray } from 'drizzle-orm';
import {
	createAssetPack,
	getUserPackLibrary,
	updateAssetPack,
	toggleActivateAssetPack,
	toggleSaveAssetPack,
	toggleLikeAssetPack,
	publishAssetPack,
	deleteAssetPack
} from '#lib/server/assetPacks/index.ts';

describe('Asset Packs unifiés (Émojis & Icônes) : Cycle de vie complet', () => {
	const suffix = Date.now().toString();
	const creatorId = `test_pack_creator_${suffix}`;
	const consumerId = `test_pack_consumer_${suffix}`;

	beforeAll(async () => {
		const now = new Date();
		await db.insert(userTable).values([
			{
				id: creatorId,
				name: 'Créateur Packs',
				username: `creator_packs_${suffix}`,
				email: `creator_packs_${suffix}@test.local`,
				emailVerified: true,
				createdAt: now,
				updatedAt: now
			},
			{
				id: consumerId,
				name: 'Consommateur Packs',
				username: `consumer_packs_${suffix}`,
				email: `consumer_packs_${suffix}@test.local`,
				emailVerified: true,
				createdAt: now,
				updatedAt: now
			}
		]);
	});

	afterAll(async () => {
		await db.delete(posts).where(inArray(posts.authorId, [creatorId, consumerId]));
		await db.delete(userAssetPacks).where(inArray(userAssetPacks.userId, [creatorId, consumerId]));
		await db.delete(assetPacks).where(inArray(assetPacks.ownerId, [creatorId, consumerId]));
		await db.delete(userTable).where(inArray(userTable.id, [creatorId, consumerId]));
	});

	it('gère le cycle de vie complet d’un pack d’émojis (création, activation, like, publication, sauvegarde tiers, soft-delete)', async () => {
		const created = await createAssetPack(creatorId, 'emoji', {
			name: 'Pack Chats Test',
			description: 'Des émojis de chats',
			payload: {
				emojis: [
					{ id: 'em_cat_1', name: 'chat_content', url: '/media/test_cat_1.webp' },
					{ id: 'em_cat_2', name: 'chat_dort', url: '/media/test_cat_2.webp' }
				]
			}
		});
		expect(created.id).toBeTruthy();
		expect(created.kind).toBe('emoji');

		const updated = await updateAssetPack(creatorId, 'emoji', created.id, {
			name: 'Pack Chats Modifié'
		});
		expect(updated.name).toBe('Pack Chats Modifié');

		const deactivated = await toggleActivateAssetPack(creatorId, 'emoji', created.id, false);
		expect(deactivated.activeIds).not.toContain(created.id);

		const activated = await toggleActivateAssetPack(creatorId, 'emoji', created.id, true);
		expect(activated.activeIds).toContain(created.id);

		const liked = await toggleLikeAssetPack(consumerId, 'emoji', created.id);
		expect(liked.isLiked).toBe(true);
		expect(liked.likesCount).toBe(1);

		const published = await publishAssetPack(creatorId, 'emoji', created.id);
		expect(published.isPublished).toBe(true);

		const savedByConsumer = await toggleSaveAssetPack(consumerId, 'emoji', created.id);
		expect(savedByConsumer.isSaved).toBe(true);

		// Soft-delete car utilisé par consumerId
		const delRes = await deleteAssetPack(creatorId, 'emoji', created.id);
		expect(delRes.softDeleted).toBe(true);

		// Quand consumerId retire le pack, il est purgé physiquement
		await toggleSaveAssetPack(consumerId, 'emoji', created.id);
		const checkDeleted = await db.query.assetPacks.findFirst({
			where: eq(assetPacks.id, created.id)
		});
		expect(checkDeleted).toBeUndefined();
	});

	it('gère le mode single d’un pack d’icônes (un seul actif à la fois) et la suppression physique directe', async () => {
		const pack1 = await createAssetPack(creatorId, 'icon', {
			name: 'Icônes A',
			payload: { icons: { 'nav.feed': '/media/a.svg' }, fallback: 'lucide' }
		});
		const pack2 = await createAssetPack(creatorId, 'icon', {
			name: 'Icônes B',
			payload: { icons: { 'nav.feed': '/media/b.svg' }, fallback: 'original' }
		});

		const lib = await getUserPackLibrary(creatorId, 'icon');
		expect(lib.activeIds).toEqual([pack2.id]);

		await toggleActivateAssetPack(creatorId, 'icon', pack1.id, true);
		const libAfter = await getUserPackLibrary(creatorId, 'icon');
		expect(libAfter.activeIds).toEqual([pack1.id]);

		const del1 = await deleteAssetPack(creatorId, 'icon', pack1.id);
		expect(del1.softDeleted).toBe(false);
		const del2 = await deleteAssetPack(creatorId, 'icon', pack2.id);
		expect(del2.softDeleted).toBe(false);
	});
});
