/**
 * @module server/db/schema/assetPacks
 * @description Tables unifiées des packs partageables (icônes, émojis, polices, filtres) et des états utilisateur (bibliothèque, activation, likes, push admin).
 */

import {
	pgTable,
	uuid,
	varchar,
	text,
	boolean,
	integer,
	timestamp,
	jsonb,
	primaryKey,
	index,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { user } from './auth';
import type { AssetPackKind, AssetPackPayload } from '#lib/assets/types.ts';

export const assetPacks = pgTable(
	'asset_packs',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		kind: varchar('kind', { length: 24 }).$type<AssetPackKind>().notNull(),
		ownerId: text('owner_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		name: varchar('name', { length: 50 }).notNull(),
		description: text('description'),
		payload: jsonb('payload').$type<AssetPackPayload>().notNull(),
		isPublished: boolean('is_published').default(false).notNull(),
		isDeletedByOwner: boolean('is_deleted_by_owner').default(false).notNull(),
		isInstanceDefault: boolean('is_instance_default').default(false).notNull(),
		likesCount: integer('likes_count').default(0).notNull(),
		sourceDomain: varchar('source_domain', { length: 255 }),
		remotePackId: varchar('remote_pack_id', { length: 255 }),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(t) => [
		index('asset_packs_kind_owner_idx').on(t.kind, t.ownerId, t.isDeletedByOwner),
		index('asset_packs_kind_default_idx').on(t.kind, t.isInstanceDefault),
		uniqueIndex('asset_packs_source_remote_uidx')
			.on(t.sourceDomain, t.remotePackId)
			.where(sql`${t.sourceDomain} IS NOT NULL`)
	]
);

export const userAssetPacks = pgTable(
	'user_asset_packs',
	{
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		packId: uuid('pack_id')
			.references(() => assetPacks.id, { onDelete: 'cascade' })
			.notNull(),
		isSaved: boolean('is_saved').default(false).notNull(),
		isActive: boolean('is_active').default(false).notNull(),
		isDefaultDisabled: boolean('is_default_disabled').default(false).notNull(),
		isLiked: boolean('is_liked').default(false).notNull(),
		adminPushedAt: timestamp('admin_pushed_at'),
		savedAt: timestamp('saved_at'),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.packId] }),
		index('user_asset_packs_user_active_idx').on(t.userId, t.isActive),
		index('user_asset_packs_pack_liked_idx').on(t.packId, t.isLiked)
	]
);
