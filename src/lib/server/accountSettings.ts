/**
 * @module server/accountSettings
 * @description Services métier des paramètres de compte utilisateur (identifiants, clés de parrainage,
 * confidentialité, notifications et comportement UI).
 */

import { db } from '#lib/server/db/index.ts';
import { inviteKeys, user } from '#lib/server/db/schema/index.ts';
import { and, count, eq, ne, sql } from 'drizzle-orm';
import { generateInviteCode } from '#lib/server/auth.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { isValidUsername } from '#lib/utils/validation.ts';
import { isSupportedLocale, normalizeUserLocale, type SupportedLocale } from '#lib/i18n/config.ts';
import {
	restoreExternalCommentsForPublicProfile,
	revokeExternalCommentsForPrivateProfile,
	sendFederatedActorUpdate
} from '#lib/server/federation/index.ts';
import {
	notifyRecoAuthorUnlisted,
	purgeUserFromAllRecoServers,
	syncUserPublicPostsToReco
} from '#lib/server/reco/index.ts';
import type { ConsentLevel } from '#lib/types/index.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ServiceResult<T = void> =
	| (T extends void ? { ok: true } : { ok: true } & T)
	| { ok: false; status: 400 | 403 | 404; message: string };

async function isUsernameTakenByOther(userId: string, username: string): Promise<boolean> {
	const [existing] = await db
		.select({ id: user.id })
		.from(user)
		.where(and(sql`LOWER(${user.username}) = LOWER(${username})`, ne(user.id, userId)))
		.limit(1);
	return Boolean(existing);
}

async function isEmailTakenByOther(userId: string, email: string): Promise<boolean> {
	const [existing] = await db
		.select({ id: user.id })
		.from(user)
		.where(and(sql`LOWER(${user.email}) = LOWER(${email})`, ne(user.id, userId)))
		.limit(1);
	return Boolean(existing);
}

/**
 * Met à jour le nom d'utilisateur après vérification de format et d'unicité.
 */
export async function updateUserUsername(
	userId: string,
	rawUsername?: string
): Promise<ServiceResult<{ message: string }>> {
	const username = rawUsername?.trim();
	if (!username) {
		return { ok: false, status: 400, message: "Le nom d'utilisateur est obligatoire." };
	}
	if (!isValidUsername(username)) {
		return {
			ok: false,
			status: 400,
			message:
				'Le pseudo doit comporter entre 3 et 30 caractères (lettres, chiffres et tirets bas uniquement).'
		};
	}

	const [currentUser] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	if (
		username.toLowerCase() !== (currentUser.username || '').toLowerCase() &&
		(await isUsernameTakenByOther(userId, username))
	) {
		return { ok: false, status: 400, message: "Ce nom d'utilisateur est déjà pris." };
	}

	const oldUsername = currentUser.username;
	await db.update(user).set({ username, updatedAt: new Date() }).where(eq(user.id, userId));

	if (oldUsername && oldUsername.toLowerCase() !== username.toLowerCase()) {
		void notifyRecoAuthorUnlisted(oldUsername)
			.then(() => syncUserPublicPostsToReco(userId))
			.catch(() => {});
	}

	return { ok: true, message: "Nom d'utilisateur mis à jour avec succès." };
}

/**
 * Met à jour l'adresse email d'un compte après validation syntaxique et d'unicité.
 */
export async function updateUserEmail(
	userId: string,
	rawEmail?: string
): Promise<ServiceResult<{ message: string }>> {
	const email = rawEmail?.trim().toLowerCase();
	if (!email) {
		return { ok: false, status: 400, message: "L'adresse email est obligatoire." };
	}
	if (!EMAIL_REGEX.test(email)) {
		return { ok: false, status: 400, message: "L'adresse email n'est pas valide." };
	}

	const [currentUser] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	if (email !== currentUser.email.toLowerCase() && (await isEmailTakenByOther(userId, email))) {
		return {
			ok: false,
			status: 400,
			message: 'Cette adresse email est déjà associée à un autre compte.'
		};
	}

	await db.update(user).set({ email, updatedAt: new Date() }).where(eq(user.id, userId));

	return { ok: true, message: 'Adresse email mise à jour avec succès.' };
}

/**
 * Met à jour conjointement le nom d'utilisateur et l'adresse email d'un compte.
 */
export async function updateUserAccountInfo(
	userId: string,
	rawUsername?: string,
	rawEmail?: string
): Promise<ServiceResult<{ message: string }>> {
	const username = rawUsername?.trim();
	const email = rawEmail?.trim().toLowerCase();

	if (!username) {
		return { ok: false, status: 400, message: "Le nom d'utilisateur (pseudo) est obligatoire." };
	}
	if (!email) {
		return { ok: false, status: 400, message: "L'adresse email est obligatoire." };
	}
	if (!isValidUsername(username)) {
		return {
			ok: false,
			status: 400,
			message:
				'Le pseudo doit comporter entre 3 et 30 caractères (lettres, chiffres et tirets bas uniquement).'
		};
	}
	if (!EMAIL_REGEX.test(email)) {
		return { ok: false, status: 400, message: "L'adresse email n'est pas valide." };
	}

	const [currentUser] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	if (
		username.toLowerCase() !== (currentUser.username || '').toLowerCase() &&
		(await isUsernameTakenByOther(userId, username))
	) {
		return {
			ok: false,
			status: 400,
			message: "Ce nom d'utilisateur est déjà utilisé par un autre compte."
		};
	}

	if (email !== currentUser.email.toLowerCase() && (await isEmailTakenByOther(userId, email))) {
		return {
			ok: false,
			status: 400,
			message: 'Cette adresse email est déjà associée à un autre compte.'
		};
	}

	const oldUsername = currentUser.username;
	await db.update(user).set({ username, email, updatedAt: new Date() }).where(eq(user.id, userId));

	if (oldUsername && oldUsername.toLowerCase() !== username.toLowerCase()) {
		void notifyRecoAuthorUnlisted(oldUsername)
			.then(() => syncUserPublicPostsToReco(userId))
			.catch(() => {});
	}

	return { ok: true, message: 'Vos identifiants ont été mis à jour avec succès.' };
}

/**
 * Génère une nouvelle clé de parrainage dans la limite du quota `maxInvites` de l'utilisateur.
 */
export async function generateUserInviteKey(userId: string): Promise<ServiceResult> {
	const [[result], [currentUser], settings] = await Promise.all([
		db.select({ value: count() }).from(inviteKeys).where(eq(inviteKeys.createdBy, userId)),
		db.select({ maxInvites: user.maxInvites }).from(user).where(eq(user.id, userId)),
		getInstanceSettings()
	]);

	const limit = currentUser?.maxInvites ?? settings.contentDefaults.defaultMaxInvites;
	if (result.value >= limit) {
		return { ok: false, status: 400, message: `Vous avez atteint votre limite de ${limit} clés.` };
	}

	const newKey = generateInviteCode('INV');
	await db.insert(inviteKeys).values({
		key: newKey,
		createdBy: userId
	});

	return { ok: true };
}

/**
 * Met à jour les préférences de comportement UI (ex: double-tap pour aimer).
 */
export async function updateUserBehaviorToggles(
	userId: string,
	doubleTap: boolean
): Promise<ServiceResult> {
	const [currentUser] = await db
		.select({ doubleTap: user.doubleTap })
		.from(user)
		.where(eq(user.id, userId));

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	await db.update(user).set({ doubleTap }).where(eq(user.id, userId));
	return { ok: true };
}

const VALID_THEMES = new Set(['system', 'light', 'dark']);

/**
 * Met à jour le thème d'affichage préféré du compte (`system`, `light`, `dark`).
 */
export async function updateUserTheme(
	userId: string,
	rawTheme?: string
): Promise<ServiceResult<{ theme: string }>> {
	const theme = (rawTheme || '').trim().toLowerCase();
	if (!VALID_THEMES.has(theme)) {
		return { ok: false, status: 400, message: 'Thème invalide.' };
	}

	const [currentUser] = await db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	await db.update(user).set({ theme }).where(eq(user.id, userId));
	return { ok: true, theme };
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const VALID_BG_PRESETS = new Set(['slate', 'neutral', 'sand', 'sage', 'lavender']);

function sanitizeThemeColorValue(
	raw: string | null | undefined,
	presetOnly = false
): string | null | undefined {
	if (raw === undefined) return undefined;
	const trimmed = (raw ?? '').trim().toLowerCase();
	if (!trimmed || trimmed === 'default') return null;
	if (presetOnly) {
		return VALID_BG_PRESETS.has(trimmed) ? trimmed : undefined;
	}
	if (HEX_COLOR_RE.test(trimmed)) return trimmed;
	return undefined;
}

/**
 * Met à jour les couleurs personnalisées du thème (`accent` hex #RRGGBB, `bg` ambiance prédéfinie).
 */
export async function updateUserThemeColors(
	userId: string,
	input: { accent?: string | null; bg?: string | null }
): Promise<ServiceResult<{ themeColors: { accent: string | null; bg: string | null } }>> {
	const accent = sanitizeThemeColorValue(input.accent, false);
	const bg = sanitizeThemeColorValue(input.bg, true);

	if (
		input.accent !== undefined &&
		input.accent !== null &&
		input.accent !== '' &&
		accent === undefined
	) {
		return {
			ok: false,
			status: 400,
			message: "Couleur d'accent invalide (format #RRGGBB attendu)."
		};
	}
	if (input.bg !== undefined && input.bg !== null && input.bg !== '' && bg === undefined) {
		return { ok: false, status: 400, message: 'Couleur de fond invalide.' };
	}

	const [currentUser] = await db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	const themeColors = {
		accent: accent ?? null,
		bg: bg ?? null
	};

	await db.update(user).set({ themeColors }).where(eq(user.id, userId));
	return { ok: true, themeColors };
}

/**
 * Met à jour la langue préférée d'un utilisateur (`null` = suivre la langue par défaut de l'instance).
 */
export async function updateUserLocale(
	userId: string,
	rawLocale?: string | null
): Promise<ServiceResult<{ locale: SupportedLocale | null }>> {
	const trimmed = (rawLocale ?? '').trim().toLowerCase();
	if (trimmed && trimmed !== 'default' && trimmed !== 'instance' && !isSupportedLocale(trimmed)) {
		return { ok: false, status: 400, message: 'Langue non prise en charge.' };
	}

	const locale = normalizeUserLocale(trimmed);
	const [currentUser] = await db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	await db.update(user).set({ locale }).where(eq(user.id, userId));
	return { ok: true, locale };
}

/**
 * Met à jour les réglages de confidentialité du profil et propage les changements fédérés
 * (mise à jour d'acteur et révocation des commentaires externes en cas de passage en privé).
 */
export async function updateUserPrivacyToggles(
	userId: string,
	input: {
		isPublicProfile: boolean;
		requireFollowRequest: boolean;
		requireMessageApproval: boolean;
		showFollowers: boolean;
		showFollowing: boolean;
		allowMentions: boolean;
	}
): Promise<ServiceResult> {
	const [currentUser] = await db
		.select({ profileVisibility: user.profileVisibility, username: user.username })
		.from(user)
		.where(eq(user.id, userId));

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	const currentVisibility = currentUser.profileVisibility || {};
	const wasPublicProfile = currentVisibility.isPublicProfile !== false;
	const newVisibility = {
		...currentVisibility,
		isPublicProfile: input.isPublicProfile,
		requireFollowRequest: !input.isPublicProfile ? true : input.requireFollowRequest,
		requireMessageApproval: input.requireMessageApproval,
		showFollowers: input.showFollowers,
		showFollowing: input.showFollowing,
		allowMentions: input.allowMentions
	};

	await db.update(user).set({ profileVisibility: newVisibility }).where(eq(user.id, userId));

	if (
		wasPublicProfile !== input.isPublicProfile ||
		currentVisibility.requireFollowRequest !== newVisibility.requireFollowRequest
	) {
		void sendFederatedActorUpdate(userId).catch((err) =>
			console.error('[Federation] Erreur ActorUpdate (privacy):', err)
		);
	}

	if (wasPublicProfile && !input.isPublicProfile) {
		void revokeExternalCommentsForPrivateProfile(userId).catch((err) =>
			console.error('[Federation] Erreur révocation commentaires externes:', err)
		);
		if (currentUser.username) {
			void notifyRecoAuthorUnlisted(currentUser.username).catch(() => {});
		}
	} else if (!wasPublicProfile && input.isPublicProfile) {
		void syncUserPublicPostsToReco(userId).catch(() => {});
	}

	return { ok: true };
}

/**
 * Met à jour le niveau de consentement algorithmique (`none` | `partial` | `total`).
 * Si l'utilisateur quitte le mode `total`, ses données pseudonymisées sont immédiatement purgées de tous les moteurs `social_reco`.
 */
export async function updateUserConsentLevel(
	userId: string,
	nextLevel: ConsentLevel
): Promise<ServiceResult> {
	if (nextLevel !== 'none' && nextLevel !== 'partial' && nextLevel !== 'total') {
		return { ok: false, status: 400, message: 'Niveau de consentement invalide.' };
	}

	const [currentUser] = await db
		.select({ consentLevel: user.consentLevel })
		.from(user)
		.where(eq(user.id, userId));

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	await db.update(user).set({ consentLevel: nextLevel }).where(eq(user.id, userId));

	if (currentUser.consentLevel === 'total' && nextLevel !== 'total') {
		await purgeUserFromAllRecoServers(userId);
	}

	return { ok: true };
}

/**
 * Republie vers leurs instances d'origine les commentaires externes révoqués lorsque le profil redevient public.
 */
export async function restoreUserExternalComments(
	userId: string
): Promise<ServiceResult<{ count: number }>> {
	const [currentUser] = await db
		.select({ profileVisibility: user.profileVisibility, username: user.username })
		.from(user)
		.where(eq(user.id, userId));

	if (!currentUser || currentUser.profileVisibility?.isPublicProfile === false) {
		return {
			ok: false,
			status: 403,
			message: 'Passez votre profil en public avant de republier vos anciens commentaires.'
		};
	}

	const restoredCount = await restoreExternalCommentsForPublicProfile(userId);
	return { ok: true, count: restoredCount };
}

/**
 * Met à jour les préférences de notifications (globales et par catégorie).
 */
export async function updateUserNotificationToggles(
	userId: string,
	input: { all: boolean; follow: boolean; message: boolean; like: boolean; comment: boolean }
): Promise<ServiceResult> {
	const [currentUser] = await db
		.select({ notificationSettings: user.notificationSettings })
		.from(user)
		.where(eq(user.id, userId));

	if (!currentUser) {
		return { ok: false, status: 404, message: 'Utilisateur introuvable.' };
	}

	const newSettings = {
		...(currentUser.notificationSettings || {}),
		...input
	};

	await db.update(user).set({ notificationSettings: newSettings }).where(eq(user.id, userId));
	return { ok: true };
}

/**
 * Récupère les clés de parrainage générées par un utilisateur (les plus récentes en premier).
 */
export async function getUserInviteKeys(userId: string) {
	return db.query.inviteKeys.findMany({
		where: eq(inviteKeys.createdBy, userId),
		orderBy: (keys, { desc }) => [desc(keys.createdAt)]
	});
}
