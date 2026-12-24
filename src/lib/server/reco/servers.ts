/**
 * @module server/reco/servers
 * @description Administration des serveurs `social_reco` enregistrés (auto-bootstrap .env, CRUD, synchronisation
 * du catalogue d'algorithmes, résolution du Store actif et dérivation de clé HMAC par serveur).
 */

import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { RECO_SERVICE_URL, RECO_API_TOKEN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { recoServers } from '#lib/server/db/schema/index.ts';
import type {
	RecoAlgorithmManifest,
	RecoServerPublicSummary,
	StoreAlgorithmEntry
} from '#lib/types/reco.ts';
import {
	fetchRecoAlgorithms,
	fetchRecoHealth,
	normalizeRecoBaseUrl,
	type RecoServerTarget
} from './client';

let envBootstrapDone = false;

export function computeAnonActorKey(hmacSalt: string, userId: string): string {
	return crypto.createHmac('sha256', hmacSalt).update(userId).digest('hex');
}

function toPublicSummary(row: typeof recoServers.$inferSelect): RecoServerPublicSummary {
	return {
		id: row.id,
		name: row.name,
		baseUrl: row.baseUrl,
		isEnabled: row.isEnabled,
		enabledAlgoIds: row.enabledAlgoIds ?? [],
		cachedAlgorithms: row.cachedAlgorithms ?? [],
		lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
		createdAt: row.createdAt.toISOString()
	};
}

/**
 * Si `RECO_SERVICE_URL` et `RECO_API_TOKEN` sont définis dans `.env` et qu'aucun serveur n'est encore configuré,
 * initialise automatiquement le serveur par défaut (idempotent).
 */
export async function ensureEnvRecoServerBootstrapped(): Promise<void> {
	if (envBootstrapDone) return;
	envBootstrapDone = true;

	const rawUrl = (RECO_SERVICE_URL || '').trim();
	const rawToken = (RECO_API_TOKEN || '').trim();
	if (!rawUrl || rawToken.length < 16) return;

	try {
		const existing = await db.select({ id: recoServers.id }).from(recoServers).limit(1);
		if (existing.length > 0) return;

		const baseUrl = normalizeRecoBaseUrl(rawUrl);
		const hmacSalt = crypto.randomBytes(32).toString('hex');
		const [created] = await db
			.insert(recoServers)
			.values({
				name: 'Moteur par défaut (.env)',
				baseUrl,
				apiToken: rawToken,
				isEnabled: true,
				hmacSalt
			})
			.returning();

		if (created) {
			await syncRecoServerCatalog(created.id).catch(() => {});
		}
	} catch (err) {
		console.warn('[Reco] Auto-bootstrap .env ignoré :', err);
	}
}

export async function listRecoServersAdmin(): Promise<RecoServerPublicSummary[]> {
	await ensureEnvRecoServerBootstrapped();
	const rows = await db.select().from(recoServers).orderBy(asc(recoServers.createdAt));
	return rows.map(toPublicSummary);
}

export async function getActiveRecoServerTargets(): Promise<
	Array<
		RecoServerTarget & {
			hmacSalt: string;
			enabledAlgoIds: string[];
			cachedAlgorithms: RecoAlgorithmManifest[];
			name: string;
		}
	>
> {
	await ensureEnvRecoServerBootstrapped();
	const rows = await db
		.select()
		.from(recoServers)
		.where(eq(recoServers.isEnabled, true))
		.orderBy(asc(recoServers.createdAt));

	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		baseUrl: r.baseUrl,
		apiToken: r.apiToken,
		hmacSalt: r.hmacSalt,
		enabledAlgoIds: r.enabledAlgoIds ?? [],
		cachedAlgorithms: r.cachedAlgorithms ?? []
	}));
}

/**
 * Retourne la liste aplatie des algorithmes activés dans le Store de l'instance.
 */
export async function listActiveStoreAlgorithms(): Promise<StoreAlgorithmEntry[]> {
	const activeServers = await getActiveRecoServerTargets();
	const entries: StoreAlgorithmEntry[] = [];

	for (const srv of activeServers) {
		const filterSet = srv.enabledAlgoIds.length > 0 ? new Set<string>(srv.enabledAlgoIds) : null;
		for (const manifest of srv.cachedAlgorithms) {
			if (filterSet && !filterSet.has(manifest.id)) continue;
			entries.push({
				serverId: srv.id,
				serverName: srv.name,
				manifest
			});
		}
	}

	return entries;
}

export async function hasActiveRecoAlgorithms(): Promise<boolean> {
	const list = await listActiveStoreAlgorithms();
	return list.length > 0;
}

export async function addRecoServer(input: {
	name: string;
	baseUrl: string;
	apiToken: string;
}): Promise<RecoServerPublicSummary> {
	const name = input.name.trim();
	if (name.length < 2 || name.length > 80) {
		throw new Error('Le nom du serveur doit contenir entre 2 et 80 caractères.');
	}
	const baseUrl = normalizeRecoBaseUrl(input.baseUrl);
	const apiToken = input.apiToken.trim();
	if (apiToken.length < 16) {
		throw new Error('Le jeton API Bearer doit contenir au moins 16 caractères.');
	}

	const tempTarget: RecoServerTarget = { id: 'probe', baseUrl, apiToken };
	const algorithms = await fetchRecoAlgorithms(tempTarget);

	const hmacSalt = crypto.randomBytes(32).toString('hex');
	const [created] = await db
		.insert(recoServers)
		.values({
			name,
			baseUrl,
			apiToken,
			isEnabled: true,
			enabledAlgoIds: algorithms.map((a) => a.id),
			cachedAlgorithms: algorithms,
			hmacSalt,
			lastSyncedAt: new Date()
		})
		.returning();

	return toPublicSummary(created);
}

export async function syncRecoServerCatalog(serverId: string): Promise<{
	summary: RecoServerPublicSummary;
	postsCount: number;
}> {
	const [row] = await db.select().from(recoServers).where(eq(recoServers.id, serverId)).limit(1);
	if (!row) throw new Error('Serveur introuvable.');

	const target: RecoServerTarget = { id: row.id, baseUrl: row.baseUrl, apiToken: row.apiToken };
	const [health, algorithms] = await Promise.all([
		fetchRecoHealth(target),
		fetchRecoAlgorithms(target)
	]);

	const validIds = new Set(algorithms.map((a) => a.id));
	const prevEnabled = (row.enabledAlgoIds ?? []).filter((id) => validIds.has(id));
	const nextEnabled = prevEnabled.length > 0 ? prevEnabled : algorithms.map((a) => a.id);

	const [updated] = await db
		.update(recoServers)
		.set({
			cachedAlgorithms: algorithms,
			enabledAlgoIds: nextEnabled,
			lastSyncedAt: new Date()
		})
		.where(eq(recoServers.id, row.id))
		.returning();

	return {
		summary: toPublicSummary(updated),
		postsCount: health.postsCount
	};
}

export async function toggleRecoServerEnabled(serverId: string, isEnabled: boolean): Promise<void> {
	await db.update(recoServers).set({ isEnabled }).where(eq(recoServers.id, serverId));
}

export async function updateRecoServerEnabledAlgos(
	serverId: string,
	enabledAlgoIds: string[]
): Promise<void> {
	const clean = Array.from(new Set(enabledAlgoIds.map((id) => id.trim()).filter(Boolean)));
	await db.update(recoServers).set({ enabledAlgoIds: clean }).where(eq(recoServers.id, serverId));
}

export async function deleteRecoServer(serverId: string): Promise<void> {
	await db.delete(recoServers).where(eq(recoServers.id, serverId));
}
