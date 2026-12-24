/**
 * @module server/db/schema/reco
 * @description Table des serveurs de recommandation externes (`social_reco`) connectés par l'administration.
 */

import { boolean, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import type { RecoAlgorithmManifest } from '#lib/types/reco.ts';

export const recoServers = pgTable('reco_servers', {
	id: uuid('id').defaultRandom().primaryKey(),
	name: varchar('name', { length: 80 }).notNull(),
	baseUrl: text('base_url').notNull(),
	apiToken: text('api_token').notNull(),
	isEnabled: boolean('is_enabled').default(true).notNull(),
	enabledAlgoIds: jsonb('enabled_algo_ids').$type<string[]>().default([]).notNull(),
	cachedAlgorithms: jsonb('cached_algorithms')
		.$type<RecoAlgorithmManifest[]>()
		.default([])
		.notNull(),
	hmacSalt: varchar('hmac_salt', { length: 128 }).notNull(),
	lastSyncedAt: timestamp('last_synced_at'),
	createdAt: timestamp('created_at').defaultNow().notNull()
});
