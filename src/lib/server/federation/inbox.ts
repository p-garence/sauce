/**
 * @module server/federation/inbox
 * @description Point d'entrée unique pour les événements fédérés entrants (`POST /api/federation/inbox`) :
 * vérification Ed25519 (instances amies + externes connues), rate-limit différencié par niveau de confiance,
 * déduplication idempotente (`federation_inbox_log`) et routage vers les handlers métiers.
 */

import { db } from '#lib/server/db/index.ts';
import { federationInboxLog, instances } from '#lib/server/db/schema/index.ts';
import { eq, lt } from 'drizzle-orm';
import { isValidUuid } from '#lib/utils/validation.ts';
import { ensureKnownInstance } from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { verifyFederationSignature } from './crypto';
import { normalizeInstanceDomain } from './network';
import type {
	FederatedInstanceRecord,
	FederationEventType,
	FederationInboxEnvelope
} from './types';

export interface InboxHandlerContext {
	eventId: string;
	sourceDomain: string;
	sourceInstance: FederatedInstanceRecord;
	isFriendInstance: boolean;
}

export type FederationInboxHandler = (
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
) => Promise<void>;

const handlers = new Map<FederationEventType, FederationInboxHandler>();

/**
 * Enregistre le handler métier pour un type d'événement fédéré entrant.
 */
export function registerInboxHandler(
	eventType: FederationEventType,
	handler: FederationInboxHandler
): void {
	handlers.set(eventType, handler);
}

// --- Rate-limiting en mémoire par domaine (fenêtre glissante 1 minute + éviction anti-fuite RAM) ---
const INBOX_WINDOW_MS = 60_000;
const INBOX_LIMIT_ALLY_PER_MIN = 240;
const INBOX_LIMIT_KNOWN_PER_MIN = 45;
const MAX_RATE_LIMIT_BUCKETS = 4096;
const MAX_INBOX_BODY_BYTES = 256 * 1024; // 256 Ko max par événement JSON
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneExpiredRateLimitBuckets(nowMs: number): void {
	if (rateLimitBuckets.size < MAX_RATE_LIMIT_BUCKETS / 2) return;
	for (const [key, bucket] of rateLimitBuckets) {
		if (nowMs >= bucket.resetAt) {
			rateLimitBuckets.delete(key);
		}
	}
	// Si toujours saturé par une attaque de domaines aléatoires, évincer les plus anciens
	if (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
		let toRemove = rateLimitBuckets.size - Math.floor(MAX_RATE_LIMIT_BUCKETS * 0.75);
		for (const key of rateLimitBuckets.keys()) {
			rateLimitBuckets.delete(key);
			toRemove--;
			if (toRemove <= 0) break;
		}
	}
}

/**
 * Vérifie et incrémente le quota de requêtes entrantes pour un domaine donné.
 * Les instances externes (`known`) ont une limite beaucoup plus stricte que les instances amies (`ally`).
 */
export function checkInboxRateLimit(
	domain: string,
	isFriendInstance: boolean,
	nowMs = Date.now()
): { allowed: boolean; remaining: number; limit: number } {
	pruneExpiredRateLimitBuckets(nowMs);
	const limit = isFriendInstance ? INBOX_LIMIT_ALLY_PER_MIN : INBOX_LIMIT_KNOWN_PER_MIN;
	const existing = rateLimitBuckets.get(domain);

	if (!existing || nowMs >= existing.resetAt) {
		rateLimitBuckets.set(domain, { count: 1, resetAt: nowMs + INBOX_WINDOW_MS });
		return { allowed: true, remaining: limit - 1, limit };
	}

	if (existing.count >= limit) {
		return { allowed: false, remaining: 0, limit };
	}

	existing.count += 1;
	return { allowed: true, remaining: limit - existing.count, limit };
}

/**
 * Réinitialise les compteurs de rate-limit de l'inbox fédérée (usage principal : tests).
 */
export function resetInboxRateLimits(): void {
	rateLimitBuckets.clear();
}

const VALID_EVENT_TYPES = new Set<FederationEventType>([
	'ActorUpdate',
	'FollowRequest',
	'FollowAccept',
	'FollowReject',
	'Unfollow',
	'PostUpsert',
	'PostDelete',
	'LikePost',
	'UnlikePost',
	'CreateComment',
	'UpdateComment',
	'DeleteComment',
	'DirectMessage',
	'DirectMessageUpdate',
	'DirectMessageDelete',
	'GroupChatSync',
	'GroupChatMessage',
	'GroupChatMessageUpdate',
	'GroupChatMessageDelete',
	'GroupChatLeave',
	'GroupChatAdminAction',
	'AccountMoved',
	'AssetPackLike',
	'StoryUpsert',
	'StoryDelete',
	'StoryLike'
]);

const INBOX_LOG_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
let lastInboxPruneAt = 0;

async function pruneOldInboxLogs(): Promise<void> {
	const now = Date.now();
	if (now - lastInboxPruneAt < 60 * 60 * 1000) return; // max 1 fois par heure
	lastInboxPruneAt = now;
	const cutoff = new Date(now - INBOX_LOG_RETENTION_MS);
	await db.delete(federationInboxLog).where(lt(federationInboxLog.receivedAt, cutoff));
}

export interface HandleInboxResult {
	ok: boolean;
	status: number;
	body: Record<string, unknown>;
}

/**
 * Vérifie une requête `GET` fédérée signée Ed25519 (depuis une instance amie ou externe non bannie),
 * avec pré-filtrage anti-DoS avant tout appel réseau de découverte et support de la rotation de clé.
 */
export async function verifyIncomingSignedGetRequest(
	request: Request,
	url: URL,
	options?: { fetchImpl?: typeof fetch; requireFederationEnabled?: boolean }
): Promise<
	| {
			ok: true;
			sourceDomain: string;
			sourceInstance: FederatedInstanceRecord;
			isFriendInstance: boolean;
	  }
	| { ok: false; status: number; error: string }
> {
	if (options?.requireFederationEnabled !== false) {
		const config = await getFederationCacheConfig();
		if (!config.enabled) {
			return { ok: false, status: 403, error: 'Fédération désactivée sur cette instance.' };
		}
	}

	const rawSender = request.headers.get('x-sauce-instance');
	const timestamp = request.headers.get('x-sauce-timestamp');
	const signature = request.headers.get('x-sauce-signature');
	if (!rawSender || !timestamp || !signature) {
		return { ok: false, status: 401, error: 'Signature fédérée requise.' };
	}

	let sourceDomain: string;
	try {
		sourceDomain = normalizeInstanceDomain(rawSender);
	} catch {
		return { ok: false, status: 400, error: 'Domaine expéditeur invalide.' };
	}

	// Pré-check local en BDD pour éviter tout fetch manifeste inutile et appliquer le rate-limit AVANT le réseau
	const existingInst = await db.query.instances.findFirst({
		where: eq(instances.domain, sourceDomain)
	});
	if (existingInst?.trustLevel === 'banned') {
		return { ok: false, status: 403, error: `L'instance "${sourceDomain}" est bannie.` };
	}

	const preIsFriend = existingInst?.friendshipStatus === 'accepted';
	const rate = checkInboxRateLimit(sourceDomain, preIsFriend);
	if (!rate.allowed) {
		return { ok: false, status: 429, error: 'Trop de requêtes fédérées depuis ce domaine.' };
	}

	let sourceInstance: FederatedInstanceRecord;
	try {
		sourceInstance = await ensureKnownInstance(sourceDomain, { fetchImpl: options?.fetchImpl });
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Instance refusée.';
		return { ok: false, status: msg.includes('bannie') ? 403 : 401, error: msg };
	}

	const signPath = `${url.pathname}${url.search}`;
	let verified: boolean =
		Boolean(sourceInstance.publicKey) &&
		verifyFederationSignature({
			publicKeyPem: sourceInstance.publicKey!,
			method: 'GET',
			path: signPath,
			rawBody: '',
			timestamp,
			signatureBase64: signature
		}).valid;

	if (!verified) {
		try {
			sourceInstance = await ensureKnownInstance(sourceDomain, {
				refreshKey: true,
				fetchImpl: options?.fetchImpl
			});
			verified =
				Boolean(sourceInstance.publicKey) &&
				verifyFederationSignature({
					publicKeyPem: sourceInstance.publicKey!,
					method: 'GET',
					path: signPath,
					rawBody: '',
					timestamp,
					signatureBase64: signature
				}).valid;
		} catch {
			verified = false;
		}
	}

	if (!verified) {
		return { ok: false, status: 401, error: 'Signature Ed25519 invalide ou expirée.' };
	}

	return {
		ok: true,
		sourceDomain,
		sourceInstance,
		isFriendInstance: sourceInstance.friendshipStatus === 'accepted'
	};
}

/**
 * Valide et traite un appel `POST /api/federation/inbox` signé Ed25519.
 */
export async function handleIncomingInboxEvent(
	request: Request,
	options?: { fetchImpl?: typeof fetch }
): Promise<HandleInboxResult> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) {
		return { ok: false, status: 403, body: { error: 'Fédération désactivée sur cette instance.' } };
	}

	const contentLength = Number(request.headers.get('content-length') || '0');
	if (Number.isFinite(contentLength) && contentLength > MAX_INBOX_BODY_BYTES) {
		return { ok: false, status: 413, body: { error: 'Payload fédéré trop volumineux.' } };
	}

	const rawSender = request.headers.get('x-sauce-instance');
	const timestamp = request.headers.get('x-sauce-timestamp');
	const signature = request.headers.get('x-sauce-signature');

	if (!rawSender || !timestamp || !signature) {
		return { ok: false, status: 401, body: { error: 'En-têtes de signature fédérée manquants.' } };
	}

	let sourceDomain: string;
	try {
		sourceDomain = normalizeInstanceDomain(rawSender);
	} catch {
		return { ok: false, status: 400, body: { error: 'Domaine expéditeur invalide.' } };
	}

	// 1. Pré-filtrage BDD + Rate-limit AVANT tout appel réseau sortant (anti-amplification)
	const existingInst = await db.query.instances.findFirst({
		where: eq(instances.domain, sourceDomain)
	});
	if (existingInst?.trustLevel === 'banned') {
		return { ok: false, status: 403, body: { error: `L'instance "${sourceDomain}" est bannie.` } };
	}

	const preIsFriend = existingInst?.friendshipStatus === 'accepted';
	const rateCheck = checkInboxRateLimit(sourceDomain, preIsFriend);
	if (!rateCheck.allowed) {
		return {
			ok: false,
			status: 429,
			body: { error: 'Trop de requêtes fédérées depuis ce domaine.' }
		};
	}

	// 2. Résoudre l'instance (amie ou externe via manifeste) et refuser si bannie
	let sourceInstance: FederatedInstanceRecord;
	try {
		sourceInstance = await ensureKnownInstance(sourceDomain, { fetchImpl: options?.fetchImpl });
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Instance expéditrice refusée.';
		const status = msg.includes('bannie') ? 403 : 401;
		return { ok: false, status, body: { error: msg } };
	}

	const isFriendInstance = sourceInstance.friendshipStatus === 'accepted';

	// 3. Lire le corps brut (avec garde-fou de taille) et vérifier la signature Ed25519 (.valid !)
	const rawBody = await request.text();
	if (Buffer.byteLength(rawBody, 'utf8') > MAX_INBOX_BODY_BYTES) {
		return { ok: false, status: 413, body: { error: 'Payload fédéré trop volumineux.' } };
	}

	const url = new URL(request.url);
	const signPath = `${url.pathname}${url.search}`;

	let verified: boolean =
		Boolean(sourceInstance.publicKey) &&
		verifyFederationSignature({
			publicKeyPem: sourceInstance.publicKey!,
			method: 'POST',
			path: signPath,
			rawBody,
			timestamp,
			signatureBase64: signature
		}).valid;

	// En cas d'échec, tenter une fois un rafraîchissement de la clé publique (rotation de clé)
	if (!verified) {
		try {
			sourceInstance = await ensureKnownInstance(sourceDomain, {
				refreshKey: true,
				fetchImpl: options?.fetchImpl
			});
			verified =
				Boolean(sourceInstance.publicKey) &&
				verifyFederationSignature({
					publicKeyPem: sourceInstance.publicKey!,
					method: 'POST',
					path: signPath,
					rawBody,
					timestamp,
					signatureBase64: signature
				}).valid;
		} catch {
			verified = false;
		}
	}

	if (!verified) {
		return { ok: false, status: 401, body: { error: 'Signature Ed25519 invalide ou expirée.' } };
	}

	// 4. Parser et valider l'enveloppe JSON
	let envelope: Partial<FederationInboxEnvelope>;
	try {
		envelope = JSON.parse(rawBody) as Partial<FederationInboxEnvelope>;
	} catch {
		return { ok: false, status: 400, body: { error: 'Corps JSON invalide.' } };
	}

	if (
		!envelope.eventId ||
		typeof envelope.eventId !== 'string' ||
		!isValidUuid(envelope.eventId) ||
		!envelope.eventType ||
		!VALID_EVENT_TYPES.has(envelope.eventType) ||
		!envelope.payload ||
		typeof envelope.payload !== 'object'
	) {
		return { ok: false, status: 400, body: { error: 'Enveloppe d’événement fédéré invalide.' } };
	}

	// 5. Idempotence (anti-rejeu / retry réseau)
	const alreadyProcessed = await db.query.federationInboxLog.findFirst({
		where: eq(federationInboxLog.eventId, envelope.eventId),
		columns: { eventId: true }
	});
	if (alreadyProcessed) {
		return { ok: true, status: 200, body: { ok: true, duplicate: true } };
	}

	// 6. Trouver le handler enregistré
	const handler = handlers.get(envelope.eventType);
	if (!handler) {
		return {
			ok: false,
			status: 501,
			body: { error: `Type d'événement "${envelope.eventType}" non pris en charge.` }
		};
	}

	try {
		await handler(envelope.payload as Record<string, unknown>, {
			eventId: envelope.eventId,
			sourceDomain,
			sourceInstance,
			isFriendInstance
		});

		await db
			.insert(federationInboxLog)
			.values({
				eventId: envelope.eventId,
				sourceDomain,
				eventType: envelope.eventType
			})
			.onConflictDoNothing();

		await db
			.update(instances)
			.set({ lastSeenAt: new Date(), lastError: null })
			.where(eq(instances.id, sourceInstance.id));

		void pruneOldInboxLogs().catch(() => {});

		return { ok: true, status: 200, body: { ok: true } };
	} catch (err) {
		const message =
			err instanceof Error ? err.message : 'Erreur lors du traitement de l’événement.';
		return { ok: false, status: 422, body: { error: message } };
	}
}
