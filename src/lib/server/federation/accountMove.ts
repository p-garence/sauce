/**
 * @module server/federation/accountMove
 * @description Protocole fédéré de migration de compte (`AccountMoved`) avec double preuve cryptographique
 * Ed25519 (ancienne instance A + nouvelle instance B), bascule automatique des abonnés et exclusion stricte des instances bannies.
 */

import crypto from 'node:crypto';
import { verifyPassword } from 'better-auth/crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { account, follows, instances, user as userTable } from '#lib/server/db/schema/index.ts';
import { sendNotification } from '#lib/server/notifications.ts';
import { isBlockedBidirectional } from '#lib/server/permissions/index.ts';
import {
	ensureKnownInstance,
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard,
	parseFederatedHandle,
	resolveRemoteActorByHandle
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { buildInstanceBaseUrl, normalizeInstanceDomain, sendSignedFederationGet } from './network';
import { enqueueFederationEvent } from './outbox';
import { sendFederatedFollowEvent } from './follows';
import type { AccountMovePreview } from '#lib/types/index.ts';
import type { RemoteActorCard } from './types';

export type { AccountMovePreview };

const MOVE_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface MoveTargetTokenPayload {
	version: '1.0';
	fromHandle: string;
	toHandle: string;
	toDomain: string;
	toActorId: string;
	issuedAt: string;
	expiresAt: string;
}

/**
 * Signe un jeton de preuve de contrôle (`MoveTargetToken`) avec la clé privée Ed25519 d'une instance.
 */
export function signMoveTargetToken(
	payload: MoveTargetTokenPayload,
	privateKeyPem: string
): string {
	const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
	const signature = crypto
		.sign(null, Buffer.from(encodedPayload, 'utf8'), privateKeyPem)
		.toString('base64url');
	return `${encodedPayload}.${signature}`;
}

/**
 * Vérifie cryptographiquement un `MoveTargetToken` avec la clé publique Ed25519 de l'instance cible B.
 */
export function verifyMoveTargetToken(params: {
	token: string;
	publicKeyPem: string;
	expectedFromHandle: string;
	expectedToHandle: string;
	now?: number;
}): { ok: true; payload: MoveTargetTokenPayload } | { ok: false; error: string } {
	const parts = params.token.trim().split('.');
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		return { ok: false, error: 'Format de jeton de migration invalide.' };
	}

	const [encodedPayload, encodedSig] = parts;
	let validSig: boolean;
	try {
		validSig = crypto.verify(
			null,
			Buffer.from(encodedPayload, 'utf8'),
			params.publicKeyPem,
			Buffer.from(encodedSig, 'base64url')
		);
	} catch {
		validSig = false;
	}

	if (!validSig) {
		return { ok: false, error: 'Signature cryptographique du jeton invalide.' };
	}

	let payload: MoveTargetTokenPayload;
	try {
		payload = JSON.parse(
			Buffer.from(encodedPayload, 'base64url').toString('utf8')
		) as MoveTargetTokenPayload;
	} catch {
		return { ok: false, error: 'Contenu du jeton illisible.' };
	}

	if (payload.version !== '1.0') {
		return { ok: false, error: 'Version de jeton non supportée.' };
	}

	const nowMs = params.now ?? Date.now();
	const expiresMs = Date.parse(payload.expiresAt);
	if (!Number.isFinite(expiresMs) || expiresMs < nowMs) {
		return { ok: false, error: 'Ce jeton de migration a expiré (validité 30 minutes).' };
	}

	if (
		payload.fromHandle !== '*' &&
		payload.fromHandle.toLowerCase() !== params.expectedFromHandle.toLowerCase()
	) {
		return {
			ok: false,
			error: `Ce jeton a été émis pour "${payload.fromHandle}" et non pour "${params.expectedFromHandle}".`
		};
	}

	if (payload.toHandle.toLowerCase() !== params.expectedToHandle.toLowerCase()) {
		return {
			ok: false,
			error: `Ce jeton cible "${payload.toHandle}" et non "${params.expectedToHandle}".`
		};
	}

	return { ok: true, payload };
}

/**
 * Extrait de manière non vérifiée le payload d'un `MoveTargetToken` (la signature est toujours vérifiée ensuite).
 */
export function peekMoveTargetTokenPayload(token: string): MoveTargetTokenPayload | null {
	const parts = token.trim().split('.');
	if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
	try {
		return JSON.parse(
			Buffer.from(parts[0], 'base64url').toString('utf8')
		) as MoveTargetTokenPayload;
	} catch {
		return null;
	}
}

/**
 * Étape 1 (sur la NOUVELLE instance B) :
 * Déclare l'ancien compte autorisé (`authorizedMoveFromHandle`, ou `*` si généré sans handle)
 * et génère un `MoveTargetToken` signé Ed25519 (validité 30 minutes).
 */
export async function createMoveTargetTokenForUser(params: {
	userId: string;
	fromHandle?: string;
	fallbackOrigin?: string;
}): Promise<{ token: string; payload: MoveTargetTokenPayload }> {
	const rawFrom = (params.fromHandle || '').trim();
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, params.userId),
		columns: { id: true, username: true, isRemote: true }
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	let normalizedFrom = '*';
	if (rawFrom) {
		const parsed = parseFederatedHandle(rawFrom);
		if (!parsed) {
			throw new Error('Handle source invalide (attendu : pseudo@ancienne-instance.tld).');
		}
		if (parsed.domain === localDomain) {
			throw new Error("L'ancien compte doit provenir d'une autre instance.");
		}
		normalizedFrom = `${parsed.username}@${parsed.domain}`.toLowerCase();
	}

	const normalizedTo = `${currentUser.username}@${localDomain}`.toLowerCase();
	const toActorId = `${buildInstanceBaseUrl(localDomain)}/actors/${currentUser.id}`;

	await db
		.update(userTable)
		.set({ authorizedMoveFromHandle: normalizedFrom })
		.where(eq(userTable.id, currentUser.id));

	const identity = await getOrCreateInstanceIdentity();
	const now = Date.now();
	const payload: MoveTargetTokenPayload = {
		version: '1.0',
		fromHandle: normalizedFrom,
		toHandle: normalizedTo,
		toDomain: localDomain,
		toActorId,
		issuedAt: new Date(now).toISOString(),
		expiresAt: new Date(now + MOVE_TOKEN_TTL_MS).toISOString()
	};

	const token = signMoveTargetToken(payload, identity.privateKeyPem);
	return { token, payload };
}

/**
 * Pré-vérification avant migration (sur l'ANCIENNE instance A) :
 * Indique si la redirection fédérée est possible, combien d'abonnés seront basculés,
 * et quels abonnés sont exclus car situés sur des instances bannies.
 */
export async function previewAccountMove(params: {
	userId: string;
	targetHandle: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<AccountMovePreview> {
	const config = await getFederationCacheConfig();
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);

	const baseEmpty: AccountMovePreview = {
		federationEnabled: config.enabled,
		canMoveFederated: false,
		reason: 'federation_disabled',
		reasonMessage: null,
		targetHandle: null,
		targetDomain: null,
		localFollowersCount: 0,
		remoteTransferableFollowersCount: 0,
		excludedBannedFollowersCount: 0,
		excludedBannedDomains: [],
		totalTransferableFollowersCount: 0
	};

	if (!config.enabled) {
		return {
			...baseEmpty,
			reason: 'federation_disabled',
			reasonMessage:
				"Cette instance est en mode privé (isolée). Utilisez l'archive portable (.tar.gz) pour déplacer votre compte et vos données."
		};
	}

	const parsed = parseFederatedHandle(params.targetHandle);
	if (!parsed) {
		return {
			...baseEmpty,
			reason: 'invalid_handle',
			reasonMessage: 'Handle cible invalide (attendu : pseudo@nouvelle-instance.tld).'
		};
	}

	if (parsed.domain === localDomain) {
		return {
			...baseEmpty,
			reason: 'same_instance',
			reasonMessage: "L'instance de destination doit être différente de l'instance actuelle."
		};
	}

	// Compter tous les abonnés acceptés (locaux + distants) et identifier les domaines bannis
	const [followerRows, bannedRows] = await Promise.all([
		db
			.select({
				followerId: userTable.id,
				isRemote: userTable.isRemote,
				homeDomain: userTable.homeDomain
			})
			.from(follows)
			.innerJoin(userTable, eq(follows.followerId, userTable.id))
			.where(and(eq(follows.followingId, params.userId), eq(follows.status, 'accepted'))),
		db
			.select({ domain: instances.domain })
			.from(instances)
			.where(eq(instances.trustLevel, 'banned'))
	]);

	const bannedDomains = new Set(bannedRows.map((r) => r.domain.toLowerCase()));
	const normalizedTargetHandle = `${parsed.username}@${parsed.domain}`;

	let localFollowersCount = 0;
	let remoteTransferableFollowersCount = 0;
	let excludedBannedFollowersCount = 0;
	const excludedBannedDomainsSet = new Set<string>();

	for (const row of followerRows) {
		if (!row.isRemote) {
			localFollowersCount++;
		} else {
			const dom = row.homeDomain?.toLowerCase() || '';
			if (dom && bannedDomains.has(dom)) {
				excludedBannedFollowersCount++;
				excludedBannedDomainsSet.add(dom);
			} else if (dom) {
				remoteTransferableFollowersCount++;
			}
		}
	}

	if (bannedDomains.has(parsed.domain)) {
		return {
			federationEnabled: true,
			canMoveFederated: false,
			reason: 'target_banned',
			reasonMessage: `L'instance "${parsed.domain}" est bannie par ce serveur. Vos abonnés actuels ne pourront pas vous suivre automatiquement là-bas, mais vous pouvez toujours exporter votre archive portable (.tar.gz) et l'importer sur votre nouveau compte.`,
			targetHandle: normalizedTargetHandle,
			targetDomain: parsed.domain,
			localFollowersCount,
			remoteTransferableFollowersCount: 0,
			excludedBannedFollowersCount:
				localFollowersCount + remoteTransferableFollowersCount + excludedBannedFollowersCount,
			excludedBannedDomains: [parsed.domain],
			totalTransferableFollowersCount: 0
		};
	}

	try {
		await ensureKnownInstance(parsed.domain, { fetchImpl: params.fetchImpl });
	} catch {
		return {
			federationEnabled: true,
			canMoveFederated: false,
			reason: 'target_unreachable',
			reasonMessage: `Impossible de joindre l'instance "${parsed.domain}" (fédération désactivée, serveur hors-ligne ou ce serveur y est banni). Utilisez l'archive portable (.tar.gz) pour déplacer vos données.`,
			targetHandle: normalizedTargetHandle,
			targetDomain: parsed.domain,
			localFollowersCount,
			remoteTransferableFollowersCount,
			excludedBannedFollowersCount,
			excludedBannedDomains: Array.from(excludedBannedDomainsSet),
			totalTransferableFollowersCount: 0
		};
	}

	return {
		federationEnabled: true,
		canMoveFederated: true,
		reason: 'ok',
		reasonMessage:
			excludedBannedFollowersCount > 0
				? `${excludedBannedFollowersCount} abonné(s) situé(s) sur des instances bannies ne seront pas transférés.`
				: null,
		targetHandle: normalizedTargetHandle,
		targetDomain: parsed.domain,
		localFollowersCount,
		remoteTransferableFollowersCount,
		excludedBannedFollowersCount,
		excludedBannedDomains: Array.from(excludedBannedDomainsSet),
		totalTransferableFollowersCount: localFollowersCount + remoteTransferableFollowersCount
	};
}

export async function verifyLocalAccountPassword(userId: string, password: string): Promise<void> {
	if (!password || !password.trim()) {
		throw new Error('Votre mot de passe actuel est requis pour confirmer la migration.');
	}
	const credAccount = await db.query.account.findFirst({
		where: and(eq(account.userId, userId), eq(account.providerId, 'credential')),
		columns: { password: true }
	});
	if (!credAccount?.password) {
		throw new Error('Impossible de vérifier le mot de passe de ce compte.');
	}
	const passwordValid = await verifyPassword({
		hash: credAccount.password,
		password
	});
	if (!passwordValid) {
		throw new Error('Mot de passe incorrect.');
	}
}

/**
 * Étape 2 (sur l'ANCIENNE instance A) :
 * Vérifie le mot de passe + le `MoveTargetToken` signé par B + `alsoKnownAs` sur B,
 * marque le compte local comme migré, bascule les abonnés locaux et diffuse `AccountMoved`.
 */
export async function executeAccountMove(params: {
	userId: string;
	targetHandle?: string;
	targetDomain?: string;
	moveToken: string;
	password: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<{
	movedToHandle: string;
	localFollowersTransferred: number;
	notifiedRemoteDomains: number;
	excludedBannedDomains: string[];
}> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) {
		throw new Error('La migration fédérée nécessite que cette instance soit en mode public.');
	}

	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, params.userId),
		columns: { id: true, username: true, isRemote: true }
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	// 1. Re-vérification du mot de passe actuel
	await verifyLocalAccountPassword(currentUser.id, params.password);

	// 2. Validation de l'instance cible B (bloque si bannie)
	let resolvedTargetHandle = (params.targetHandle || '').trim();
	if (!resolvedTargetHandle && params.targetDomain) {
		const expectedDomain = normalizeInstanceDomain(params.targetDomain);
		const peeked = peekMoveTargetTokenPayload(params.moveToken);
		if (!peeked || !peeked.toHandle || !peeked.toDomain) {
			throw new Error('Jeton de migration invalide ou incomplet.');
		}
		if (peeked.toDomain.toLowerCase() !== expectedDomain) {
			throw new Error(
				`Ce jeton a été généré sur "${peeked.toDomain}" et ne correspond pas au domaine "${expectedDomain}".`
			);
		}
		resolvedTargetHandle = peeked.toHandle;
	}

	const parsed = parseFederatedHandle(resolvedTargetHandle);
	if (!parsed) {
		throw new Error('Handle cible invalide (attendu : pseudo@nouvelle-instance.tld).');
	}
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	if (parsed.domain === localDomain) {
		throw new Error("L'instance de destination doit être différente de l'instance actuelle.");
	}

	const fromHandle = `${currentUser.username}@${localDomain}`.toLowerCase();
	const toHandle = `${parsed.username}@${parsed.domain}`.toLowerCase();

	const targetInstance = await ensureKnownInstance(parsed.domain, {
		refreshKey: true,
		fetchImpl: params.fetchImpl
	});
	if (!targetInstance.publicKey) {
		throw new Error(`Clé publique introuvable pour l'instance "${parsed.domain}".`);
	}

	// 3. Vérification cryptographique du MoveTargetToken signé par B
	const tokenCheck = verifyMoveTargetToken({
		token: params.moveToken,
		publicKeyPem: targetInstance.publicKey,
		expectedFromHandle: fromHandle,
		expectedToHandle: toHandle
	});
	if (!tokenCheck.ok) {
		throw new Error(tokenCheck.error);
	}

	// 4. Vérification directe de `alsoKnownAs` sur l'acteur B
	const identity = await getOrCreateInstanceIdentity();
	const actorRes = await sendSignedFederationGet<{ actor?: RemoteActorCard }>({
		targetDomain: parsed.domain,
		pathWithQuery: `/api/federation/actor?username=${encodeURIComponent(parsed.username)}`,
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: config.remoteFetchTimeoutMs,
		fetchImpl: params.fetchImpl
	});
	const targetCard = actorRes.ok
		? parseAndValidateRemoteActorCard(actorRes.body?.actor, parsed.domain)
		: null;
	if (!targetCard) {
		throw new Error(`Impossible de vérifier le compte cible "${toHandle}" sur "${parsed.domain}".`);
	}
	if (!targetCard.alsoKnownAs?.includes(fromHandle) && !targetCard.alsoKnownAs?.includes('*')) {
		throw new Error(
			`Le compte cible "${toHandle}" n'a pas encore autorisé la migration depuis "${fromHandle}".`
		);
	}

	const targetRemoteUser = await ensureRemoteUser(targetCard);
	const fromActorCard = await getLocalActorCard(currentUser.username, params.fallbackOrigin);
	if (!fromActorCard) {
		throw new Error("Impossible de construire la carte d'acteur locale.");
	}

	// 5. Marquer le compte local comme migré
	const now = new Date();
	await db
		.update(userTable)
		.set({
			movedToHandle: toHandle,
			movedToActorId: targetCard.remoteActorId,
			movedAt: now
		})
		.where(eq(userTable.id, currentUser.id));

	// 6. Basculer les abonnés locaux de A vers @target@B et lister les domaines abonnés non bannis
	const [followerRows, bannedRows] = await Promise.all([
		db
			.select({
				id: userTable.id,
				username: userTable.username,
				isRemote: userTable.isRemote,
				homeDomain: userTable.homeDomain
			})
			.from(follows)
			.innerJoin(userTable, eq(follows.followerId, userTable.id))
			.where(and(eq(follows.followingId, currentUser.id), eq(follows.status, 'accepted'))),
		db
			.select({ domain: instances.domain })
			.from(instances)
			.where(eq(instances.trustLevel, 'banned'))
	]);
	const bannedDomains = new Set(bannedRows.map((r) => r.domain.toLowerCase()));

	const transferredLocalFollowerHandles: string[] = [];
	const remoteFollowerDomains = new Set<string>();
	const excludedBannedDomains = new Set<string>();

	for (const row of followerRows) {
		if (!row.isRemote && row.username) {
			const blocked = await isBlockedBidirectional(row.id, targetRemoteUser.id);
			if (blocked) continue;

			await db
				.insert(follows)
				.values({
					followerId: row.id,
					followingId: targetRemoteUser.id,
					status: 'accepted'
				})
				.onConflictDoNothing();

			await db
				.delete(follows)
				.where(and(eq(follows.followerId, row.id), eq(follows.followingId, currentUser.id)));

			transferredLocalFollowerHandles.push(`${row.username.toLowerCase()}@${localDomain}`);

			await sendNotification({
				recipientId: row.id,
				actorId: targetRemoteUser.id,
				type: 'follow',
				actionState: 'accepted',
				content: `@${fromHandle} a migré vers @${toHandle}. Votre abonnement a été transféré automatiquement.`
			}).catch(() => {});

			await sendFederatedFollowEvent({
				followerId: row.id,
				targetId: targetRemoteUser.id,
				action: 'follow'
			}).catch(() => {});
		} else if (row.isRemote && row.homeDomain) {
			const dom = row.homeDomain.toLowerCase();
			if (bannedDomains.has(dom)) {
				excludedBannedDomains.add(dom);
			} else if (dom !== parsed.domain) {
				remoteFollowerDomains.add(dom);
			}
		}
	}

	const eventPayload = {
		fromActor: fromActorCard,
		fromHandle,
		toHandle,
		toDomain: parsed.domain,
		toActorId: targetCard.remoteActorId,
		moveToken: params.moveToken,
		transferredLocalFollowerHandles
	};

	// 7. Diffuser AccountMoved vers B (instance cible) et toutes les instances tierces abonnées non bannies
	const domainsToNotify = new Set<string>([parsed.domain, ...remoteFollowerDomains]);
	await Promise.all(
		Array.from(domainsToNotify).map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'AccountMoved',
				payload: eventPayload
			})
		)
	);

	return {
		movedToHandle: toHandle,
		localFollowersTransferred: transferredLocalFollowerHandles.length,
		notifiedRemoteDomains: domainsToNotify.size,
		excludedBannedDomains: Array.from(excludedBannedDomains)
	};
}

/**
 * Annule la redirection de migration sur l'ancien compte local.
 */
export async function cancelAccountMove(userId: string): Promise<void> {
	await db
		.update(userTable)
		.set({
			movedToHandle: null,
			movedToActorId: null,
			movedAt: null
		})
		.where(eq(userTable.id, userId));
}

/**
 * Handler inbox pour l'événement fédéré `AccountMoved`.
 * - Vérifie la double preuve cryptographique (signature de A via inbox + MoveTargetToken signé par B).
 * - Rejette proprement si l'instance cible B est bannie localement.
 * - Sur l'instance cible B : auto-accepte les abonnés transférés dont le domaine n'est pas banni sur B.
 * - Sur une instance tierce C : bascule automatiquement les abonnés locaux de @old@A vers @new@B.
 */
async function handleIncomingAccountMoved(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const fromActor = parseAndValidateRemoteActorCard(payload.fromActor, ctx.sourceDomain);
	const fromHandle =
		typeof payload.fromHandle === 'string' ? payload.fromHandle.trim().toLowerCase() : '';
	const toHandle =
		typeof payload.toHandle === 'string' ? payload.toHandle.trim().toLowerCase() : '';
	const toDomain =
		typeof payload.toDomain === 'string' ? normalizeInstanceDomain(payload.toDomain) : '';
	const toActorId = typeof payload.toActorId === 'string' ? payload.toActorId.trim() : '';
	const moveToken = typeof payload.moveToken === 'string' ? payload.moveToken.trim() : '';

	if (!fromActor || !fromHandle || !toHandle || !toDomain || !toActorId || !moveToken) {
		throw new Error('Payload AccountMoved incomplet.');
	}

	const expectedFromHandle = `${fromActor.username}@${ctx.sourceDomain}`.toLowerCase();
	if (fromHandle !== expectedFromHandle) {
		throw new Error('Incohérence anti-spoofing sur fromHandle dans AccountMoved.');
	}

	const localDomain = getLocalInstanceDomain();

	// Récupérer la clé publique de B (si C a banni B, ensureKnownInstance lève une erreur et bloque le transfert)
	let targetPublicKey: string;
	if (toDomain === localDomain) {
		const identity = await getOrCreateInstanceIdentity();
		targetPublicKey = identity.publicKeyPem;
	} else {
		const targetInst = await ensureKnownInstance(toDomain);
		if (!targetInst.publicKey) {
			throw new Error(`Clé publique manquante pour l'instance cible "${toDomain}".`);
		}
		targetPublicKey = targetInst.publicKey;
	}

	const tokenCheck = verifyMoveTargetToken({
		token: moveToken,
		publicKeyPem: targetPublicKey,
		expectedFromHandle: fromHandle,
		expectedToHandle: toHandle
	});
	if (!tokenCheck.ok) {
		throw new Error(`Preuve de migration rejetée : ${tokenCheck.error}`);
	}

	// Marquer le compte distant d'origine en cache comme migré
	const oldRemoteUser = await ensureRemoteUser(fromActor);
	await db
		.update(userTable)
		.set({
			movedToHandle: toHandle,
			movedToActorId: toActorId,
			movedAt: new Date()
		})
		.where(eq(userTable.id, oldRemoteUser.id));

	// Cas 1 : Cette instance est la NOUVELLE instance cible B -> auto-accepter les abonnés certifiés
	if (toDomain === localDomain) {
		const targetLocalUsername = toHandle.split('@')[0];
		const targetLocalUser = await db.query.user.findFirst({
			where: and(
				eq(userTable.isRemote, false),
				sql`lower(${userTable.username}) = ${targetLocalUsername}`
			),
			columns: { id: true, authorizedMoveFromHandle: true }
		});
		if (
			!targetLocalUser ||
			(targetLocalUser.authorizedMoveFromHandle !== fromHandle &&
				targetLocalUser.authorizedMoveFromHandle !== '*')
		) {
			throw new Error("Ce compte local n'a pas autorisé cette migration.");
		}

		const transferredHandles = Array.isArray(payload.transferredLocalFollowerHandles)
			? payload.transferredLocalFollowerHandles.filter((h): h is string => typeof h === 'string')
			: [];

		for (const handle of transferredHandles.slice(0, 500)) {
			const parsedFollower = parseFederatedHandle(handle);
			if (!parsedFollower || parsedFollower.domain !== ctx.sourceDomain) continue;
			try {
				const remoteFollower = await resolveRemoteActorByHandle(handle);
				if (!remoteFollower) continue;
				const blocked = await isBlockedBidirectional(remoteFollower.id, targetLocalUser.id);
				if (blocked) continue;

				await db
					.insert(follows)
					.values({
						followerId: remoteFollower.id,
						followingId: targetLocalUser.id,
						status: 'accepted'
					})
					.onConflictDoUpdate({
						target: [follows.followerId, follows.followingId],
						set: { status: 'accepted' }
					});
			} catch {
				// Tolérance de panne individuelle
			}
		}

		// Recalcul du followersCount sur B
		const countRows = await db
			.select({ count: sql<number>`count(*)::int` })
			.from(follows)
			.where(and(eq(follows.followingId, targetLocalUser.id), eq(follows.status, 'accepted')));
		await db
			.update(userTable)
			.set({ followersCount: countRows[0]?.count ?? 0 })
			.where(eq(userTable.id, targetLocalUser.id));
		return;
	}

	// Cas 2 : Cette instance est une instance tierce C -> basculer nos abonnés locaux vers @new@B
	const targetRemoteUser = await resolveRemoteActorByHandle(toHandle);
	if (!targetRemoteUser) return;

	const localFollowers = await db
		.select({
			followerId: userTable.id,
			isRemote: userTable.isRemote,
			status: follows.status
		})
		.from(follows)
		.innerJoin(userTable, eq(follows.followerId, userTable.id))
		.where(eq(follows.followingId, oldRemoteUser.id));

	for (const row of localFollowers) {
		if (row.isRemote) continue;
		const blocked = await isBlockedBidirectional(row.followerId, targetRemoteUser.id);
		if (blocked) continue;

		await db
			.insert(follows)
			.values({
				followerId: row.followerId,
				followingId: targetRemoteUser.id,
				status: row.status
			})
			.onConflictDoNothing();

		await db
			.delete(follows)
			.where(
				and(eq(follows.followerId, row.followerId), eq(follows.followingId, oldRemoteUser.id))
			);

		await sendNotification({
			recipientId: row.followerId,
			actorId: targetRemoteUser.id,
			type: 'follow',
			actionState: 'accepted',
			content: `@${fromHandle} a migré vers @${toHandle}. Votre abonnement a été transféré automatiquement.`
		}).catch(() => {});

		await sendFederatedFollowEvent({
			followerId: row.followerId,
			targetId: targetRemoteUser.id,
			action: 'follow'
		}).catch(() => {});
	}
}

/**
 * Retourne un résumé sobre de l'instance locale et de son réseau fédéré (instances amies et bannies)
 * destiné aux membres connectés dans l'onglet Paramètres > Instance (aucun secret exposé).
 */
export async function getMemberInstanceOverview(fallbackOrigin?: string): Promise<{
	domain: string;
	friendInstances: Array<{
		domain: string;
		displayName: string | null;
		description: string | null;
	}>;
	bannedInstances: Array<{ domain: string; displayName: string | null }>;
}> {
	const domain = getLocalInstanceDomain(fallbackOrigin);
	const rows = await db
		.select({
			domain: instances.domain,
			displayName: instances.displayName,
			description: instances.description,
			trustLevel: instances.trustLevel,
			friendshipStatus: instances.friendshipStatus
		})
		.from(instances)
		.catch(() => []);

	const friendInstances = rows
		.filter((r) => r.friendshipStatus === 'accepted' && r.trustLevel !== 'banned')
		.map((r) => ({
			domain: r.domain,
			displayName: r.displayName,
			description: r.description
		}));

	const bannedInstances = rows
		.filter((r) => r.trustLevel === 'banned')
		.map((r) => ({
			domain: r.domain,
			displayName: r.displayName
		}));

	return { domain, friendInstances, bannedInstances };
}

/**
 * Enregistre le handler inbox pour l'événement fédéré `AccountMoved`.
 */
export function registerFederationAccountMoveHandlers(): void {
	registerInboxHandler('AccountMoved', handleIncomingAccountMoved);
}
