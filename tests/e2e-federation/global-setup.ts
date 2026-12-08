import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import postgres from 'postgres';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const FED_TEST_DBS = ['social_test_fed_a', 'social_test_fed_b'] as const;

async function resetDatabase(originalUrl: string, dbName: string) {
	const defaultDbUrl = originalUrl.replace(/\/[^/?]+(\?.*)?$/, '/postgres$1');
	const sqlDefault = postgres(defaultDbUrl, { onnotice: () => {} });

	try {
		const dbList = await sqlDefault`SELECT datname FROM pg_database WHERE datname = ${dbName}`;
		if (dbList.length === 0) {
			console.log(`📦 Création de la base "${dbName}"...`);
			await sqlDefault.unsafe(`CREATE DATABASE "${dbName}"`);
		}
	} finally {
		await sqlDefault.end();
	}

	const targetDbUrl = originalUrl.replace(/\/[^/?]+(\?.*)?$/, `/${dbName}$1`);
	const sqlTarget = postgres(targetDbUrl, { onnotice: () => {} });

	try {
		console.log(`🧹 Nettoyage du schéma de "${dbName}"...`);
		await sqlTarget`DROP SCHEMA public CASCADE;`;
		await sqlTarget`CREATE SCHEMA public;`;
		await sqlTarget`GRANT ALL ON SCHEMA public TO public;`;
	} finally {
		await sqlTarget.end();
	}

	console.log(`🏗️ Application du schéma Drizzle sur "${dbName}"...`);
	execSync('npx drizzle-kit push --force', {
		stdio: 'pipe',
		env: { ...process.env, DATABASE_URL: targetDbUrl }
	});
}

async function globalSetup() {
	console.log('🔄 Initialisation des 2 instances de test fédération (A & B)...');

	const originalUrl = process.env.DATABASE_URL;
	if (!originalUrl) throw new Error("DATABASE_URL n'est pas défini dans le .env");

	// Nettoyage des dossiers de données/cache des tests précédents
	for (const dir of ['data_test_fed_a', 'data_test_fed_b']) {
		fs.rmSync(path.resolve(process.cwd(), dir), { recursive: true, force: true });
	}

	for (const dbName of FED_TEST_DBS) {
		await resetDatabase(originalUrl, dbName);
	}

	console.log('✅ Bases de test fédération prêtes (social_test_fed_a & social_test_fed_b) !');
}

export default globalSetup;
