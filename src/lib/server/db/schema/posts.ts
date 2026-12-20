/**
 * @module server/db/schema/posts
 * @description Tables des publications, likes, vues et publications masquées.
 */

import {
	pgTable,
	uuid,
	varchar,
	text,
	timestamp,
	boolean,
	integer,
	jsonb,
	primaryKey,
	type AnyPgColumn,
	index,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { assetPacks } from './assetPacks';
import { postTypeEnum, postVisibilityEnum, commentVisibilityEnum } from './enums';

export const posts = pgTable(
	'posts',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		authorId: text('author_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		postType: postTypeEnum('post_type').notNull(),
		content: text('content'),
		mediaUrls: jsonb('media_urls'),
		attachedPackId: uuid('attached_pack_id').references(() => assetPacks.id, {
			onDelete: 'set null'
		}),
		visibility: postVisibilityEnum('visibility').default('public').notNull(),
		commentVisibility: commentVisibilityEnum('comment_visibility').default('inherit').notNull(),
		groupId: text('group_id'),
		expiresAt: timestamp('expires_at'),
		isFederated: boolean('is_federated').default(false).notNull(),
		isSystem: boolean('is_system').default(false).notNull(),
		sourceDomain: varchar('source_domain', { length: 255 }),
		remotePostId: varchar('remote_post_id', { length: 255 }),
		originalUrl: varchar('original_url', { length: 512 }),
		importedOriginKey: varchar('imported_origin_key', { length: 255 }),
		likesCount: integer('likes_count').default(0).notNull(),
		commentsCount: integer('comments_count').default(0).notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(t) => [
		index('posts_author_id_idx').on(t.authorId),
		index('posts_created_at_idx').on(t.createdAt),
		index('posts_visibility_idx').on(t.visibility),
		index('posts_created_at_id_idx').on(t.createdAt.desc(), t.id.desc()),
		index('posts_author_created_id_idx').on(t.authorId, t.createdAt.desc(), t.id.desc()),
		uniqueIndex('posts_author_imported_origin_uidx').on(t.authorId, t.importedOriginKey),
		index('posts_likes_id_idx').on(t.likesCount.desc(), t.id.desc()),
		uniqueIndex('posts_source_remote_uidx').on(t.sourceDomain, t.remotePostId)
	]
);

export const comments = pgTable(
	'comments',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		postId: uuid('post_id')
			.references(() => posts.id, { onDelete: 'cascade' })
			.notNull(),
		authorId: text('author_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		parentId: uuid('parent_id').references((): AnyPgColumn => comments.id, { onDelete: 'cascade' }),
		content: text('content').notNull(),
		likesCount: integer('likes_count').default(0).notNull(),
		sourceDomain: varchar('source_domain', { length: 255 }),
		remoteCommentId: varchar('remote_comment_id', { length: 255 }),
		revokedRemotelyAt: timestamp('revoked_remotely_at'),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [
		index('comments_post_id_idx').on(table.postId),
		index('comments_author_id_idx').on(table.authorId),
		index('comments_post_created_idx').on(table.postId, table.createdAt.asc()),
		uniqueIndex('comments_source_remote_uidx').on(table.sourceDomain, table.remoteCommentId)
	]
);

export const postLikes = pgTable(
	'post_likes',
	{
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		postId: uuid('post_id')
			.references(() => posts.id, { onDelete: 'cascade' })
			.notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.postId] }),
		index('post_likes_post_id_idx').on(t.postId),
		index('post_likes_user_created_idx').on(t.userId, t.createdAt)
	]
);

export const commentLikes = pgTable(
	'comment_likes',
	{
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		commentId: uuid('comment_id')
			.references(() => comments.id, { onDelete: 'cascade' })
			.notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.commentId] })]
);

export const hiddenPosts = pgTable(
	'hidden_posts',
	{
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		postId: uuid('post_id')
			.references(() => posts.id, { onDelete: 'cascade' })
			.notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.postId] })]
);

export const postViews = pgTable(
	'post_views',
	{
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		postId: uuid('post_id')
			.references(() => posts.id, { onDelete: 'cascade' })
			.notNull(),
		viewedAt: timestamp('viewed_at').defaultNow().notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.postId] })]
);

export const federatedPostRecipients = pgTable(
	'federated_post_recipients',
	{
		postId: uuid('post_id')
			.references(() => posts.id, { onDelete: 'cascade' })
			.notNull(),
		userId: text('user_id')
			.references(() => user.id, { onDelete: 'cascade' })
			.notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.postId, t.userId] }),
		index('federated_post_recipients_user_idx').on(t.userId)
	]
);
