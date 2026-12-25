/**
 * @module server/federation/oneClickMigration
 * @description Migration de compte en 1 clic par clé d'invitation (pré-vérification du quota + création/import + transfert des abonnés).
 */

import fs from 'node:fs/promises';
import { and, eq, isNull, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { inviteKeys, user as userTable } from '#lib/server/db/schema/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import {
	assertInstanceStorageAvailable,
	formatBytes,
	getUserMediaUsage
} from '#lib/server/media/index.ts';
import {
	exportUserAccountArchive,
	importUserAccountArchive,
	type AccountImportReport
} from '#lib/server/accountMigration/archive.ts';
import { registerUserWithInviteKey } from '#lib/server/users.ts';
import { ensureKnownInstance } from './actorResolver';
import {
	createMoveTargetTokenForUser,
	executeAccountMove,
	verifyLocalAccountPassword
} from './accountMove';
import { assertLocalFederationEnabled } from './cacheConfig';
import { getLocalInstanceDomain, getOrCreateInstanceIdentity } from './identity';
import { buildInstanceBaseUrl, normalizeInstanceDomain, sendSignedFederationPost } from './network';

export interface InviteMigrationPreflightResult {
	ok: boolean;
	targetDomain: string;
	inviteValid: boolean;
	usernameAvailable: boolean;
	emailAvailable: boolean;
	requiredBytes: number;
	defaultStorageQuotaBytes: number;
	quotaSufficient: boolean;
	instanceQuotaSufficient: boolean;
	reason: string | null;
}

function normalizeUsername(raw: string): string {
	return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
	return username.length >= 3 && username.length <= 32 && /^[a-z0-9_.-]+$/.test(username);
}

/**
 * Côté instance cible B : vérifie la clé d'invitation, la disponibilité du pseudo/email et le quota disque.
 */
export async function handleIncomingMigrationPreflight(params: {
	inviteCode: string;
	username: string;
	email: string;
	requiredBytes: number;
	fallbackOrigin?: string;
}): Promise<InviteMigrationPreflightResult> {
	await assertLocalFederationEnabled();

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	const settings = await getInstanceSettings();
	const defaultStorageQuotaBytes = settings.mediaSettings.defaultStorageQuotaBytes;
	const requiredBytes = Math.max(0, Math.floor(Number(params.requiredBytes) || 0));

	const key = params.inviteCode.trim();
	const username = normalizeUsername(params.username);
	const email = params.email.trim().toLowerCase();

	const [validKey] = key
		? await db
				.select({ id: inviteKeys.id })
				.from(inviteKeys)
				.where(and(eq(inviteKeys.key, key), isNull(inviteKeys.usedBy)))
				.limit(1)
		: [];
	const inviteValid = Boolean(validKey);

	let usernameAvailable = isValidUsername(username);
	let emailAvailable = email.includes('@') && email.length >= 5;

	if (usernameAvailable || emailAvailable) {
		const existing = await db
			.select({ username: userTable.username, email: userTable.email })
			.from(userTable)
			.where(or(eq(userTable.username, username), eq(userTable.email, email)));

		for (const row of existing) {
			if (row.username?.toLowerCase() === username) usernameAvailable = false;
			if (row.email?.toLowerCase() === email) emailAvailable = false;
		}
	}

	const quotaSufficient = requiredBytes <= defaultStorageQuotaBytes;
	let instanceQuotaSufficient = true;
	try {
		await assertInstanceStorageAvailable(requiredBytes);
	} catch {
		instanceQuotaSufficient = false;
	}

	let reason: string | null = null;
	if (!inviteValid) {
		reason = "Clé d'invitation invalide ou déjà utilisée sur l'instance cible.";
	} else if (!isValidUsername(username)) {
		reason = 'Pseudo invalide (3 à 32 caractères : lettres, chiffres, _, ., -).';
	} else if (!usernameAvailable) {
		reason = `Le pseudo "${username}" est déjà pris sur ${localDomain}.`;
	} else if (!emailAvailable) {
		reason = `Cette adresse e-mail est déjà utilisée ou invalide sur ${localDomain}.`;
	} else if (!quotaSufficient) {
		reason = `Vos médias occupent ${formatBytes(requiredBytes)}, mais le quota par défaut sur ${localDomain} est de ${formatBytes(defaultStorageQuotaBytes)}. Créez d'abord votre compte sur ${localDomain}, demandez à son administrateur d'augmenter votre espace, puis utilisez l'option « J'ai déjà un compte sur l'instance cible » ci-dessous.`;
	} else if (!instanceQuotaSufficient) {
		reason = `L'instance ${localDomain} ne dispose pas d'assez d'espace disque global pour accueillir vos médias (${formatBytes(requiredBytes)}).`;
	}

	return {
		ok: reason === null,
		targetDomain: localDomain,
		inviteValid,
		usernameAvailable,
		emailAvailable,
		requiredBytes,
		defaultStorageQuotaBytes,
		quotaSufficient,
		instanceQuotaSufficient,
		reason
	};
}

/**
 * Côté instance cible B : crée le compte avec la clé d'invitation, importe l'archive et retourne un `MoveTargetToken`.
 */
export async function handleIncomingRegisterAndImport(params: {
	inviteCode: string;
	username: string;
	email: string;
	password: string;
	sourceHandle: string;
	archiveBase64: string;
	fallbackOrigin?: string;
}): Promise<{
	targetHandle: string;
	targetUsername: string;
	targetDomain: string;
	moveToken: string;
	importReport: AccountImportReport;
}> {
	await assertLocalFederationEnabled();

	const archiveBuffer = Buffer.from(params.archiveBase64 || '', 'base64');
	if (archiveBuffer.byteLength === 0) {
		throw new Error('Archive de compte vide ou invalide.');
	}

	const username = normalizeUsername(params.username);
	const email = params.email.trim().toLowerCase();
	const key = params.inviteCode.trim();

	if (!isValidUsername(username)) {
		throw new Error('Pseudo invalide (3 à 32 caractères : lettres, chiffres, _, ., -).');
	}
	if (!params.password || params.password.length < 8) {
		throw new Error('Le nouveau mot de passe doit contenir au moins 8 caractères.');
	}

	const signup = await registerUserWithInviteKey({
		email,
		password: params.password,
		username,
		key,
		headers: new Headers()
	});
	if (!signup.ok) {
		throw new Error(signup.message || 'Impossible de créer le compte sur cette instance.');
	}

	const [createdUser] = await db
		.select({ id: userTable.id, username: userTable.username })
		.from(userTable)
		.where(eq(userTable.username, username))
		.limit(1);

	if (!createdUser || !createdUser.username) {
		throw new Error('Compte créé introuvable.');
	}

	await db
		.update(userTable)
		.set({ hasCompletedSetup: true })
		.where(eq(userTable.id, createdUser.id));

	const importReport = await importUserAccountArchive(
		createdUser.id,
		archiveBuffer,
		{
			importProfile: true,
			importPosts: true,
			importStories: true,
			importPacks: true,
			importFollowing: true
		},
		params.fallbackOrigin
	);

	const tokenResult = await createMoveTargetTokenForUser({
		userId: createdUser.id,
		fromHandle: params.sourceHandle,
		fallbackOrigin: params.fallbackOrigin
	});

	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	return {
		targetHandle: `${createdUser.username}@${localDomain}`.toLowerCase(),
		targetUsername: createdUser.username,
		targetDomain: localDomain,
		moveToken: tokenResult.token,
		importReport
	};
}

/**
 * Côté instance source A : pré-vérifie la compatibilité (clé d'invitation, pseudo, email et quota) sur l'instance cible B.
 */
export async function checkInviteMigrationOnSource(params: {
	userId: string;
	targetDomain: string;
	inviteCode: string;
	username: string;
	email: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<InviteMigrationPreflightResult> {
	await assertLocalFederationEnabled();

	const cleanDomain = normalizeInstanceDomain(params.targetDomain);
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	if (cleanDomain === localDomain) {
		throw new Error("L'instance cible doit être différente de votre instance actuelle.");
	}

	// Vérifie que l'instance cible est joignable, publique et non bannie
	await ensureKnownInstance(cleanDomain, { refreshKey: true, fetchImpl: params.fetchImpl });

	const usage = await getUserMediaUsage(params.userId);
	const identity = await getOrCreateInstanceIdentity();

	const res = await sendSignedFederationPost({
		targetDomain: cleanDomain,
		path: '/api/federation/account-migration/preflight',
		payload: {
			inviteCode: params.inviteCode.trim(),
			username: normalizeUsername(params.username),
			email: params.email.trim().toLowerCase(),
			requiredBytes: usage.totalBytes
		},
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: 10_000,
		fetchImpl: params.fetchImpl
	});

	const body = (res.body ?? null) as
		(Partial<InviteMigrationPreflightResult> & { error?: string }) | null;
	if (!res.ok || !body || typeof body.ok !== 'boolean') {
		throw new Error(body?.error || `Impossible de vérifier la compatibilité sur "${cleanDomain}".`);
	}

	return body as InviteMigrationPreflightResult;
}

/**
 * Côté instance source A : exécute la migration complète en 1 clic (export -> création & import sur B -> transfert des abonnés).
 */
export async function executeInviteMigrationOnSource(params: {
	userId: string;
	targetDomain: string;
	inviteCode: string;
	newUsername: string;
	newEmail: string;
	newPassword: string;
	currentPassword: string;
	fallbackOrigin?: string;
	fetchImpl?: typeof fetch;
}): Promise<{
	targetHandle: string;
	targetUrl: string;
	importReport: AccountImportReport;
	moveReport: Awaited<ReturnType<typeof executeAccountMove>>;
}> {
	await assertLocalFederationEnabled();
	await verifyLocalAccountPassword(params.userId, params.currentPassword);

	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, params.userId),
		columns: { id: true, username: true, isRemote: true }
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	const cleanDomain = normalizeInstanceDomain(params.targetDomain);
	const localDomain = getLocalInstanceDomain(params.fallbackOrigin);
	if (cleanDomain === localDomain) {
		throw new Error("L'instance cible doit être différente de votre instance actuelle.");
	}

	// 1. Pré-contrôle strict avant d'exporter l'archive
	const preflight = await checkInviteMigrationOnSource({
		userId: params.userId,
		targetDomain: cleanDomain,
		inviteCode: params.inviteCode,
		username: params.newUsername,
		email: params.newEmail,
		fallbackOrigin: params.fallbackOrigin,
		fetchImpl: params.fetchImpl
	});
	if (!preflight.ok) {
		throw new Error(preflight.reason || 'Migration impossible vers cette instance.');
	}

	// 2. Export de l'archive portable
	const exported = await exportUserAccountArchive(params.userId, params.fallbackOrigin);
	let archiveBase64: string;
	try {
		const archiveBuffer = await fs.readFile(exported.archivePath);
		archiveBase64 = archiveBuffer.toString('base64');
	} finally {
		await exported.cleanup();
	}

	// 3. Création du compte + import de l'archive sur l'instance cible B
	const identity = await getOrCreateInstanceIdentity();
	const sourceHandle = `${currentUser.username}@${localDomain}`.toLowerCase();

	const remoteRes = await sendSignedFederationPost({
		targetDomain: cleanDomain,
		path: '/api/federation/account-migration/register-and-import',
		payload: {
			inviteCode: params.inviteCode.trim(),
			username: normalizeUsername(params.newUsername),
			email: params.newEmail.trim().toLowerCase(),
			password: params.newPassword,
			sourceHandle,
			archiveBase64
		},
		senderDomain: localDomain,
		privateKeyPem: identity.privateKeyPem,
		timeoutMs: 120_000,
		fetchImpl: params.fetchImpl
	});

	const remoteBody = (remoteRes.body ?? null) as {
		targetHandle?: string;
		targetUsername?: string;
		targetDomain?: string;
		moveToken?: string;
		importReport?: AccountImportReport;
		error?: string;
	} | null;

	if (
		!remoteRes.ok ||
		!remoteBody?.targetHandle ||
		!remoteBody?.moveToken ||
		!remoteBody?.importReport
	) {
		throw new Error(
			remoteBody?.error || `Échec de la création/importation du compte sur "${cleanDomain}".`
		);
	}

	// 4. Transfert automatique des abonnés + bannière de redirection sur l'instance source A
	const moveReport = await executeAccountMove({
		userId: params.userId,
		targetHandle: remoteBody.targetHandle,
		moveToken: remoteBody.moveToken,
		password: params.currentPassword,
		fallbackOrigin: params.fallbackOrigin,
		fetchImpl: params.fetchImpl
	});

	return {
		targetHandle: remoteBody.targetHandle,
		targetUrl: `${buildInstanceBaseUrl(cleanDomain)}/login`,
		importReport: remoteBody.importReport,
		moveReport
	};
}
