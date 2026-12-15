/**
 * @module server/db/schema/drafts
 * @description Table des brouillons de publications utilisateur.
 */

import { pgTable, uuid, text, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import { user } from './auth';
import { iconSets } from './icons';
import { emojiSets } from './emojis';
import { postVisibilityEnum } from './enums';
import type { CarouselItem } from '$lib/types';

export const postDrafts = pgTable(
	'post_drafts',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		authorId: text('author_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		caption: text('caption'),
		items: jsonb('items').$type<CarouselItem[]>().default([]).notNull(),
		customTags: jsonb('custom_tags').$type<string[]>().default([]).notNull(),
		removedTags: jsonb('removed_tags').$type<string[]>().default([]).notNull(),
		visibility: postVisibilityEnum('visibility').default('public').notNull(),
		groupId: text('group_id'),
		iconSetId: uuid('icon_set_id').references(() => iconSets.id, { onDelete: 'set null' }),
		emojiSetId: uuid('emoji_set_id').references(() => emojiSets.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(t) => [
		index('post_drafts_author_id_idx').on(t.authorId),
		index('post_drafts_author_updated_idx').on(t.authorId, t.updatedAt.desc())
	]
);
