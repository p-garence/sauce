import {
	pgTable,
	varchar,
	text,
	timestamp,
	uuid,
	jsonb,
	index,
	uniqueIndex
} from 'drizzle-orm/pg-core';

/**
 * Identité cryptographique locale de l'instance (paire de clés Ed25519).
 * Table strictement interne au serveur : ne jamais exposer `privateKeyPem` au client.
 */
export const instanceIdentity = pgTable('instance_identity', {
	id: varchar('id', { length: 50 }).primaryKey().default('default'),
	publicKeyPem: text('public_key_pem').notNull(),
	privateKeyPem: text('private_key_pem').notNull(),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at')
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull()
});

/**
 * Cache PostgreSQL optionnel des posts publics issus des instances amies.
 * Utilisé lorsque `federationSettings.feedCacheStrategy === 'db'` (pour benchmarks ou persistance inter-redémarrages).
 */
export const federatedFeedCache = pgTable(
	'federated_feed_cache',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		sourceDomain: varchar('source_domain', { length: 255 }).notNull(),
		remotePostId: varchar('remote_post_id', { length: 255 }).notNull(),
		authorUsername: varchar('author_username', { length: 255 }).notNull(),
		payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
		publishedAt: timestamp('published_at').notNull(),
		fetchedAt: timestamp('fetched_at').defaultNow().notNull(),
		expiresAt: timestamp('expires_at').notNull()
	},
	(table) => [
		uniqueIndex('fed_feed_cache_domain_post_uidx').on(table.sourceDomain, table.remotePostId),
		index('fed_feed_cache_domain_pub_idx').on(table.sourceDomain, table.publishedAt),
		index('fed_feed_cache_expires_idx').on(table.expiresAt)
	]
);
