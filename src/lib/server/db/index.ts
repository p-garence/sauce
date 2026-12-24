/**
 * @module server/db
 * @description Initialisation du client PostgreSQL et de l'instance Drizzle ORM.
 */

import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

const globalForDb = globalThis as unknown as {
	__saucePgClient?: ReturnType<typeof postgres>;
};

export const client = globalForDb.__saucePgClient ?? postgres(DATABASE_URL, { max: 20 });
globalForDb.__saucePgClient = client;

export const db = drizzle(client, { schema });
