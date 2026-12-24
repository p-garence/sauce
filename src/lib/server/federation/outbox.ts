/**
 * @module server/federation/outbox
 * @description File d'envoi persistante (PostgreSQL) pour les événements fédérés sortants,
 * avec backoff exponentiel, exécution non-bloquante (`kickOutbox`) et worker léger de rattrapage.
 */

import { db } from '#lib/server/db/index.ts';
import { federationOutbox, instances } from '#lib/server/db/schema/index.ts';
import { and, asc, desc, eq, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { normalizeInstanceDomain, sendSignedFederationPost } from './network';
import type { FederationEventType, FederationOutboxStats } from './types';

/** Délais de backoff exponentiel entre tentatives : 10s, 1m, 5m, 30m */
export const OUTBOX_BACKOFF_SECONDS = [10, 60, 300, 1800] as const;
export const OUTBOX_MAX_ATTEMPTS = 5;
const OUTBOX_WORKER_INTERVAL_MS = 30_000;
const OUTBOX_BATCH_SIZE = 30;
const OUTBOX_MAX_DOMAIN_CONCURRENCY = 4;
const OUTBOX_STALE_PROCESSING_MS = 2 * 60 * 1000; // 2 min avant récupération après redémarrage
const OUTBOX_SENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

let isDraining = false;
let workerTimer: ReturnType<typeof setInterval> | null = null;
let lastOutboxPruneAt = 0;

async function pruneOldSentOutboxEvents(): Promise<void> {
	const now = Date.now();
	if (now - lastOutboxPruneAt < 60 * 60 * 1000) return; // max 1 fois par heure
	lastOutboxPruneAt = now;
	const cutoff = new Date(now - OUTBOX_SENT_RETENTION_MS);
	await db
		.delete(federationOutbox)
		.where(and(eq(federationOutbox.status, 'sent'), lt(federationOutbox.sentAt, cutoff)));
}

/**
 * Calcule la prochaine date de retry pour un nombre de tentatives déjà effectuées (`attempts >= 1`).
 * Retourne `null` si le plafond `OUTBOX_MAX_ATTEMPTS` est atteint (passage en `failed`).
 */
export function computeNextRetryDate(attempts: number, now = new Date()): Date | null {
	if (attempts >= OUTBOX_MAX_ATTEMPTS) {
		return null;
	}
	const delayIndex = Math.min(Math.max(0, attempts - 1), OUTBOX_BACKOFF_SECONDS.length - 1);
	const delaySeconds = OUTBOX_BACKOFF_SECONDS[delayIndex];
	return new Date(now.getTime() + delaySeconds * 1000);
}

/**
 * Enfile un événement fédéré dans `federation_outbox` et déclenche immédiatement un traitement
 * asynchrone non-bloquant.
 */
export async function enqueueFederationEvent(params: {
	targetDomain: string;
	eventType: FederationEventType;
	payload: Record<string, unknown>;
	kick?: boolean;
}): Promise<{ id: string }> {
	const domain = normalizeInstanceDomain(params.targetDomain);

	const [row] = await db
		.insert(federationOutbox)
		.values({
			targetDomain: domain,
			eventType: params.eventType,
			payload: params.payload,
			status: 'pending',
			attempts: 0,
			nextRetryAt: new Date()
		})
		.returning({ id: federationOutbox.id });

	if (params.kick !== false) {
		kickOutbox();
	}

	return { id: row.id };
}

/**
 * Déclenche une passe asynchrone sur la file d'envoi sans bloquer la requête courante.
 */
export function kickOutbox(): void {
	if (isDraining) return;
	queueMicrotask(() => {
		void processPendingOutboxBatch().catch((err) => {
			console.error('[Federation Outbox] Erreur lors du traitement asynchrone:', err);
		});
	});
}

/**
 * Traite un lot d'événements en attente (`status = 'pending' AND nextRetryAt <= now()`,
 * ou bloqués en `'processing'` suite à un redémarrage).
 * Garantit l'ordre FIFO par domaine cible tout en parallélisant jusqu'à 4 domaines distincts.
 */
export async function processPendingOutboxBatch(options?: {
	limit?: number;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<{ processed: number; sent: number; retried: number; failed: number }> {
	if (isDraining) {
		return { processed: 0, sent: 0, retried: 0, failed: 0 };
	}

	isDraining = true;
	let processed = 0;
	let sent = 0;
	let retried = 0;
	let failed = 0;

	try {
		const config = await getFederationCacheConfig();
		if (!config.enabled) {
			return { processed: 0, sent: 0, retried: 0, failed: 0 };
		}

		const now = new Date();
		const staleCutoff = new Date(now.getTime() - OUTBOX_STALE_PROCESSING_MS);

		const dueRows = await db
			.select()
			.from(federationOutbox)
			.where(
				or(
					and(eq(federationOutbox.status, 'pending'), lte(federationOutbox.nextRetryAt, now)),
					and(
						eq(federationOutbox.status, 'processing'),
						lte(federationOutbox.nextRetryAt, staleCutoff)
					)
				)
			)
			.orderBy(asc(federationOutbox.createdAt))
			.limit(options?.limit ?? OUTBOX_BATCH_SIZE);

		if (dueRows.length === 0) {
			void pruneOldSentOutboxEvents().catch(() => {});
			return { processed: 0, sent: 0, retried: 0, failed: 0 };
		}

		const localDomain = getLocalInstanceDomain(options?.fallbackOrigin);
		const identity = await getOrCreateInstanceIdentity();

		// Pré-chargement en 1 seule requête des niveaux de confiance des domaines ciblés
		const uniqueDomains = Array.from(new Set(dueRows.map((r) => r.targetDomain)));
		const instanceRows = await db
			.select({ domain: instances.domain, trustLevel: instances.trustLevel })
			.from(instances)
			.where(inArray(instances.domain, uniqueDomains));
		const bannedDomains = new Set(
			instanceRows.filter((i) => i.trustLevel === 'banned').map((i) => i.domain)
		);

		// Regrouper par domaine cible pour conserver l'ordre FIFO strict par domaine
		const queuesByDomain = new Map<string, typeof dueRows>();
		for (const row of dueRows) {
			const q = queuesByDomain.get(row.targetDomain) ?? [];
			q.push(row);
			queuesByDomain.set(row.targetDomain, q);
		}

		const domainQueues = Array.from(queuesByDomain.values());
		let queueIdx = 0;

		async function drainDomainQueue(rows: typeof dueRows): Promise<void> {
			for (const row of rows) {
				processed++;

				if (bannedDomains.has(row.targetDomain)) {
					await db
						.update(federationOutbox)
						.set({
							status: 'failed',
							attempts: row.attempts + 1,
							lastError: 'Instance cible bannie.'
						})
						.where(eq(federationOutbox.id, row.id));
					failed++;
					continue;
				}

				// Verrou optimiste : passer en 'processing' et actualiser nextRetryAt pour détecter un crash
				await db
					.update(federationOutbox)
					.set({ status: 'processing', nextRetryAt: new Date() })
					.where(eq(federationOutbox.id, row.id));

				const nextAttempts = row.attempts + 1;
				let errorMessage: string | null;
				let isPermanentError = false;

				try {
					const res = await sendSignedFederationPost({
						targetDomain: row.targetDomain,
						path: '/api/federation/inbox',
						senderDomain: localDomain,
						privateKeyPem: identity.privateKeyPem,
						timeoutMs: config.remoteFetchTimeoutMs,
						fetchImpl: options?.fetchImpl,
						payload: {
							eventId: row.id,
							eventType: row.eventType,
							payload: row.payload
						}
					});

					if (res.ok) {
						await db
							.update(federationOutbox)
							.set({
								status: 'sent',
								attempts: nextAttempts,
								sentAt: new Date(),
								lastError: null
							})
							.where(eq(federationOutbox.id, row.id));
						sent++;
						continue;
					}

					if (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408) {
						isPermanentError = true;
					}
					errorMessage =
						typeof res.body?.error === 'string'
							? `HTTP ${res.status}: ${res.body.error}`
							: `HTTP ${res.status}`;
				} catch (err) {
					errorMessage = err instanceof Error ? err.message : 'Erreur réseau inconnue';
				}

				const nextRetry = isPermanentError ? null : computeNextRetryDate(nextAttempts);
				if (nextRetry) {
					await db
						.update(federationOutbox)
						.set({
							status: 'pending',
							attempts: nextAttempts,
							nextRetryAt: nextRetry,
							lastError: errorMessage
						})
						.where(eq(federationOutbox.id, row.id));
					retried++;
				} else {
					await db
						.update(federationOutbox)
						.set({
							status: 'failed',
							attempts: nextAttempts,
							lastError: errorMessage
						})
						.where(eq(federationOutbox.id, row.id));
					failed++;
				}
			}
		}

		const workerCount = Math.min(OUTBOX_MAX_DOMAIN_CONCURRENCY, domainQueues.length);
		await Promise.all(
			Array.from({ length: workerCount }, async () => {
				while (queueIdx < domainQueues.length) {
					const current = domainQueues[queueIdx++];
					if (current) await drainDomainQueue(current);
				}
			})
		);

		void pruneOldSentOutboxEvents().catch(() => {});
	} finally {
		isDraining = false;
	}

	return { processed, sent, retried, failed };
}

/**
 * Remet tous les événements en échec (`status = 'failed'`) dans la file `pending` et lance un traitement.
 */
export async function retryFailedOutboxEvents(): Promise<number> {
	const updated = await db
		.update(federationOutbox)
		.set({
			status: 'pending',
			attempts: 0,
			nextRetryAt: new Date(),
			lastError: null
		})
		.where(eq(federationOutbox.status, 'failed'))
		.returning({ id: federationOutbox.id });

	if (updated.length > 0) {
		kickOutbox();
	}
	return updated.length;
}

/**
 * Retourne les statistiques de la file d'envoi et les derniers échecs pour `/admin/federation`.
 */
export async function getOutboxStats(): Promise<FederationOutboxStats> {
	const counts = await db
		.select({
			status: federationOutbox.status,
			count: sql<number>`count(*)::int`
		})
		.from(federationOutbox)
		.groupBy(federationOutbox.status);

	const map = new Map(counts.map((c) => [c.status, c.count]));

	const recentFailures = await db
		.select({
			id: federationOutbox.id,
			targetDomain: federationOutbox.targetDomain,
			eventType: federationOutbox.eventType,
			attempts: federationOutbox.attempts,
			lastError: federationOutbox.lastError,
			createdAt: federationOutbox.createdAt
		})
		.from(federationOutbox)
		.where(eq(federationOutbox.status, 'failed'))
		.orderBy(desc(federationOutbox.createdAt))
		.limit(10);

	return {
		pending: map.get('pending') ?? 0,
		processing: map.get('processing') ?? 0,
		sent: map.get('sent') ?? 0,
		failed: map.get('failed') ?? 0,
		recentFailures
	};
}

/**
 * Démarre la boucle de rattrapage périodique (idempotente, 1 seul timer par processus Node).
 */
export function startOutboxWorker(): void {
	if (workerTimer) return;
	workerTimer = setInterval(() => {
		void processPendingOutboxBatch().catch((err) => {
			console.error('[Federation Outbox] Erreur worker périodique:', err);
		});
	}, OUTBOX_WORKER_INTERVAL_MS);
	if (typeof workerTimer.unref === 'function') {
		workerTimer.unref();
	}
}
