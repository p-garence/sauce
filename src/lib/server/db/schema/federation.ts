/**
 * @module server/db/schema/federation
 * @description Tables de fédération (instances, outbox, déduplication inbox et commentaires externes).
 */

import {
	pgTable,
	varchar,
	text,
	timestamp,
	uuid,
	integer,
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

/**
 * File d'envoi persistante (Outbox) pour les événements fédérés sortants (Phase 3).
 * Permet des envois non-bloquants avec backoff exponentiel et reprise automatique.
 */
export const federationOutbox = pgTable(
	'federation_outbox',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		targetDomain: varchar('target_domain', { length: 255 }).notNull(),
		eventType: varchar('event_type', { length: 50 }).notNull(),
		payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
		status: varchar('status', { length: 20 }).default('pending').notNull(),
		attempts: integer('attempts').default(0).notNull(),
		nextRetryAt: timestamp('next_retry_at').defaultNow().notNull(),
		lastError: text('last_error'),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		sentAt: timestamp('sent_at')
	},
	(table) => [
		index('fed_outbox_status_retry_idx').on(table.status, table.nextRetryAt),
		index('fed_outbox_target_created_idx').on(table.targetDomain, table.createdAt)
	]
);

/**
 * Journal des événements reçus sur `/api/federation/inbox` pour garantir l'idempotence (anti-rejeu).
 */
export const federationInboxLog = pgTable(
	'federation_inbox_log',
	{
		eventId: uuid('event_id').primaryKey(),
		sourceDomain: varchar('source_domain', { length: 255 }).notNull(),
		eventType: varchar('event_type', { length: 50 }).notNull(),
		receivedAt: timestamp('received_at').defaultNow().notNull()
	},
	(table) => [index('fed_inbox_log_received_idx').on(table.receivedAt)]
);
