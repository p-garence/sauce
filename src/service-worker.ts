/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

const sw = self as unknown as ServiceWorkerGlobalScope;

// 1. Installation immédiate
sw.addEventListener('install', () => {
	sw.skipWaiting();
});

// 2. Activation immédiate et prise de contrôle des clients
sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

// NOTE IMPORTANTE SUR LE CACHE :
// Nous n'interceptons délibérément PAS l'événement 'fetch'.
// Cela évite tout problème de cache bloquant ou de version obsolète lors des déploiements.
// L'application tourne ainsi toujours avec le code serveur et client le plus récent.

interface StoredNotificationData {
	url?: string;
	notificationId?: string;
	entityId?: string;
	type?: string;
	count?: number;
	items?: string[];
	allMessages?: boolean;
	isGrouped?: boolean;
}

const GROUPED_NOTIFICATION_TAG = 'sauce-grouped';
const MAX_GROUPED_PREVIEW_ITEMS = 4;

// 3. Réception de notifications Web Push
sw.addEventListener('push', (event) => {
	const pushData = event.data;
	if (!pushData) return;

	event.waitUntil(
		(async () => {
			const clientList = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
			// Détection : l'application est-elle ouverte et au premier plan (active) ?
			const isAppFocused = clientList.some((client) => client.focused);

			// Mise à jour de la pastille rouge sur l'icône de l'écran d'accueil (App Badging)
			if ('setAppBadge' in sw.navigator) {
				try {
					await (sw.navigator as unknown as { setAppBadge: () => Promise<void> }).setAppBadge();
				} catch {
					// Ignorer si non supporté sur ce navigateur/OS
				}
			}

			// RÈGLE : Pas de bannière push OS si l'utilisateur est déjà actif sur l'application !
			// L'interface in-app (BottomBar, pastille cloche, chat) prend le relais en direct.
			if (isAppFocused) {
				return;
			}

			let payload: {
				title?: string;
				body?: string;
				icon?: string;
				badge?: string;
				url?: string;
				tag?: string;
				data?: Record<string, unknown>;
			};

			try {
				payload = pushData.json();
			} catch {
				payload = { body: pushData.text() };
			}

			const title = payload.title || 'Sauce et Ail';
			const body = payload.body || '';
			const icon = payload.icon || '/icon-192.png';
			const badge = payload.badge || '/icon-192.png';
			const notifType = typeof payload.data?.type === 'string' ? payload.data.type : undefined;
			const isIncomingMessage = notifType === 'message';
			const incomingPreview = body ? `${title} : ${body}` : title;

			const existing = await sw.registration.getNotifications();
			// Si la seule notification active partage le même tag (ex: mise à jour d'un même fil),
			// on laisse le remplacement natif par tag sans regrouper.
			const hasOtherNotifications =
				existing.length > 0 &&
				!(existing.length === 1 && payload.tag && existing[0].tag === payload.tag);

			if (!hasOtherNotifications) {
				const options: NotificationOptions & { renotify?: boolean } = {
					body,
					icon,
					badge,
					tag: payload.tag || undefined,
					renotify: Boolean(payload.tag),
					data: {
						url: payload.url || '/',
						notificationId:
							typeof payload.data?.notificationId === 'string'
								? payload.data.notificationId
								: undefined,
						entityId:
							typeof payload.data?.entityId === 'string' ? payload.data.entityId : undefined,
						type: notifType,
						count: 1,
						items: [incomingPreview],
						allMessages: isIncomingMessage,
						isGrouped: false
					} satisfies StoredNotificationData
				};

				await sw.registration.showNotification(title, options);
				return;
			}

			// Regroupement maison dans le Service Worker :
			// Empêche Chrome Android de créer une « notification résumé » OS qui ouvre un onglet Chrome
			// au lieu de passer par `notificationclick` dans la PWA.
			let totalCount = 1;
			let allMessages = isIncomingMessage;
			const previews: string[] = [];

			for (const notif of existing) {
				const d = (notif.data || {}) as StoredNotificationData;
				totalCount += typeof d.count === 'number' && d.count > 0 ? d.count : 1;
				const notifIsMessage = d.isGrouped ? Boolean(d.allMessages) : d.type === 'message';
				if (!notifIsMessage) {
					allMessages = false;
				}
				if (Array.isArray(d.items) && d.items.length > 0) {
					previews.push(...d.items);
				} else {
					previews.push(notif.body ? `${notif.title} : ${notif.body}` : notif.title);
				}
				// Fermer les anciennes notifications de tags différents pour qu'il n'en reste qu'une seule
				if (notif.tag !== GROUPED_NOTIFICATION_TAG) {
					notif.close();
				}
			}

			previews.push(incomingPreview);
			const recentPreviews = previews.slice(-MAX_GROUPED_PREVIEW_ITEMS);
			const hiddenCount = Math.max(0, totalCount - recentPreviews.length);
			const groupedBody =
				hiddenCount > 0
					? `${recentPreviews.join('\n')}\n+ ${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}`
					: recentPreviews.join('\n');

			const groupedTitle = allMessages
				? `${totalCount} nouveaux messages`
				: `${totalCount} nouvelles notifications`;

			const groupedOptions: NotificationOptions & { renotify?: boolean } = {
				body: groupedBody,
				icon,
				badge,
				tag: GROUPED_NOTIFICATION_TAG,
				renotify: true,
				data: {
					url: allMessages ? '/chat' : '/flux',
					count: totalCount,
					items: recentPreviews,
					allMessages,
					isGrouped: true
				} satisfies StoredNotificationData
			};

			await sw.registration.showNotification(groupedTitle, groupedOptions);
		})()
	);
});

// 4. Clic sur la notification
sw.addEventListener('notificationclick', (event) => {
	event.notification.close();

	// Réinitialisation de la pastille rouge lors du clic
	if ('clearAppBadge' in sw.navigator) {
		(sw.navigator as unknown as { clearAppBadge: () => Promise<void> })
			.clearAppBadge()
			.catch(() => {});
	}

	const notifData = (event.notification.data || {}) as StoredNotificationData;
	const rawUrl = notifData.url || '/';
	const targetUrl = new URL(rawUrl, sw.location.origin).href;
	const notificationId = notifData.notificationId;

	// Lancer l'accusé de lecture en parallèle sans bloquer focus()/openWindow()
	// (sur mobile, un await réseau avant openWindow peut faire expirer le user-gesture PWA).
	const markReadPromise = notificationId
		? fetch(`/api/notifications/read?id=${encodeURIComponent(notificationId)}`, {
				method: 'POST'
			}).catch(() => {
				// Ignorer en mode hors ligne
			})
		: Promise.resolve();

	const openOrFocusPromise = (async () => {
		const clientList = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
		const messagePayload = {
			type: 'NOTIFICATION_CLICK',
			url: targetUrl,
			rawUrl,
			notificationId,
			entityId: notifData.entityId
		};

		// Normalisation d'URL pour comparaison robuste (sans trailing slash ni hash)
		const normalize = (u: string) => u.split('#')[0].replace(/\/+$/, '');
		const targetNorm = normalize(targetUrl);

		// 1. Si une fenêtre est déjà exactement sur l'URL cible, on lui donne le focus et on lui signale le clic
		for (const client of clientList) {
			if (normalize(client.url) === targetNorm && 'focus' in client) {
				client.postMessage(messagePayload);
				return client.focus();
			}
		}

		// 2. Si une fenêtre de l'appli (ex: PWA installée ou onglet) est ouverte,
		// on lui transmet l'événement pour naviguer en interne via SvelteKit (goto) et on lui donne le focus.
		// Cela évite un client.navigate() brutal qui détruit le contexte PWA sous Firefox Mobile.
		for (const client of clientList) {
			if (client.url.startsWith(sw.location.origin) && 'focus' in client) {
				client.postMessage(messagePayload);
				return client.focus();
			}
		}

		// 3. Sinon, aucune fenêtre n'est ouverte, on en ouvre une avec l'URL absolue
		if (sw.clients.openWindow) {
			return sw.clients.openWindow(targetUrl);
		}
	})();

	event.waitUntil(Promise.all([openOrFocusPromise, markReadPromise]));
});
