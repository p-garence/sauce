/**
 * @module server/push
 * @description Envoi de notifications Web Push (VAPID) et gestion des souscriptions d'appareils.
 */

import webpush from 'web-push';
import { VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '$app/env/private';
import { PUBLIC_VAPID_KEY } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { pushSubscriptions } from '#lib/server/db/schema/index.ts';
import { eq, and } from 'drizzle-orm';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getInstanceIconUrls } from '#lib/utils/instanceIcon.ts';

const publicKey = PUBLIC_VAPID_KEY || process.env.PUBLIC_VAPID_KEY || '';
const privateKey = VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY || '';
const subject = VAPID_SUBJECT || process.env.VAPID_SUBJECT || 'mailto:admin@sauce-et-ail.local';

let vapidReady = false;
if (publicKey && privateKey) {
	try {
		webpush.setVapidDetails(subject, publicKey, privateKey);
		vapidReady = true;
	} catch (err) {
		console.error('[WebPush] Configuration VAPID invalide, push désactivé :', err);
	}
}

export type PushNotificationPayload = {
	title: string;
	body: string;
	icon?: string;
	url?: string;
	tag?: string;
	data?: Record<string, unknown>;
};

/**
 * Envoie une notification Web Push à tous les appareils enregistrés de l'utilisateur.
 * Supprime automatiquement les souscriptions révoquées (410 Gone / 404 Not Found).
 */
export async function sendPushNotification(
	userId: string,
	payload: PushNotificationPayload
): Promise<void> {
	if (!vapidReady) {
		console.warn('[WebPush] Clés VAPID non configurées, push ignoré.');
		return;
	}

	try {
		const userSubscriptions = await db
			.select()
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, userId));

		if (!userSubscriptions || userSubscriptions.length === 0) {
			return;
		}

		const settings = await getInstanceSettings();
		const { icon192 } = getInstanceIconUrls(settings.generalSettings.instanceIconUrl);

		const jsonPayload = JSON.stringify({
			title: payload.title,
			body: payload.body,
			icon: payload.icon || icon192,
			badge: icon192,
			url: payload.url || '/',
			tag: payload.tag,
			data: payload.data
		});

		const sendPromises = userSubscriptions.map(async (sub) => {
			const pushConfig = {
				endpoint: sub.endpoint,
				keys: {
					p256dh: sub.p256dh,
					auth: sub.auth
				}
			};

			try {
				await webpush.sendNotification(pushConfig, jsonPayload);
			} catch (err: unknown) {
				const error = err as { statusCode?: number };
				// 410 (Gone) ou 404 (Not Found) = souscription expirée ou désinstallée
				if (error.statusCode === 410 || error.statusCode === 404) {
					console.log(`[WebPush] Nettoyage souscription expirée: ${sub.id}`);
					await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
				} else {
					console.error(`[WebPush] Erreur d'envoi pour ${sub.id}:`, err);
				}
			}
		});

		await Promise.allSettled(sendPromises);
	} catch (error) {
		console.error("[WebPush] Erreur globale lors de l'envoi push:", error);
	}
}

/**
 * Enregistre ou met à jour une souscription Web Push pour un utilisateur.
 */
export async function upsertPushSubscription(params: {
	userId: string;
	endpoint: string;
	p256dh: string;
	auth: string;
	userAgent: string | null;
}): Promise<void> {
	const { userId, endpoint, p256dh, auth, userAgent } = params;
	await db
		.insert(pushSubscriptions)
		.values({ userId, endpoint, p256dh, auth, userAgent })
		.onConflictDoUpdate({
			target: pushSubscriptions.endpoint,
			set: { userId, p256dh, auth, userAgent }
		});
}

/**
 * Supprime une souscription Web Push appartenant à un utilisateur.
 */
export async function deletePushSubscription(userId: string, endpoint: string): Promise<void> {
	await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)));
}
