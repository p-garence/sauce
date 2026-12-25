/**
 * @module client/globalStreamState
 * @description Connexion SSE temps réel, badges de notifications/messages non lus et événements globaux.
 */
import { browser } from '$app/env';

import type {
	ChatMessage,
	AppNotification,
	StreamEvent,
	MessageReactionGroup
} from '#lib/types/index.ts';

class GlobalStreamState {
	// ÉTATS
	unreadChatIds = $state<string[]>([]);
	mutedChatIds = $state<string[]>([]);
	activeChatId = $state<string | null>(null);
	latestMessage = $state<ChatMessage | null>(null);
	deletedMessage = $state<{ messageId: string; chatId: string; message?: ChatMessage } | null>(
		null
	);
	updatedMessage = $state<ChatMessage | null>(null);
	reactionUpdate = $state<{
		chatId: string;
		messageId: string;
		reactions: MessageReactionGroup[];
	} | null>(null);

	notifs = $state<AppNotification[]>([]);
	hasMoreNotifs = $state(false);
	unreadNotifsCount = $state(0);

	currentUserId: string | null = null;
	private eventSource: EventSource | null = null;
	private visibilityHandler: (() => void) | null = null;
	private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

	init(userId: string) {
		if (!browser) return;
		const isSameUser = this.currentUserId === userId;
		this.currentUserId = userId;

		if (!isSameUser || !this.eventSource || this.eventSource.readyState === EventSource.CLOSED) {
			this.syncInitialState();
			this.connectSSE();
		}

		if (!this.visibilityHandler) {
			this.visibilityHandler = () => {
				if (document.visibilityState === 'visible') {
					if (!this.eventSource || this.eventSource.readyState === EventSource.CLOSED) {
						this.connectSSE();
					} else {
						this.syncInitialState();
					}
				}
			};
			document.addEventListener('visibilitychange', this.visibilityHandler);
		}
	}

	/**
	 * Met à jour la pastille rouge sur l'icône de l'app sur l'écran d'accueil (PWA)
	 */
	updateAppBadge() {
		if (!browser || !('setAppBadge' in navigator)) return;
		const total = this.unreadChatIds.length + this.unreadNotifsCount;
		if (total > 0) {
			navigator.setAppBadge(total).catch(() => {});
		} else {
			navigator.clearAppBadge().catch(() => {});
		}
	}

	// Séparé pour plus de clarté
	private async syncInitialState() {
		fetch('/api/chat/unread')
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (!data) return;
				this.unreadChatIds = data.unreadChatIds || [];
				this.mutedChatIds = data.mutedChatIds || [];
				this.updateAppBadge();
			})
			.catch(() => {});

		fetch('/api/notifications')
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (!data) return;
				this.notifs = data.notifications || [];
				this.hasMoreNotifs = data.hasMore ?? false;
				if (data.unreadCount !== undefined) {
					this.unreadNotifsCount = data.unreadCount;
				}
				this.updateAppBadge();
			})
			.catch(() => {});
	}

	private connectSSE() {
		if (this.reconnectTimeout) {
			clearTimeout(this.reconnectTimeout);
			this.reconnectTimeout = null;
		}
		if (this.eventSource) {
			this.eventSource.close();
			this.eventSource = null;
		}
		if (!this.currentUserId) return;

		const es = new EventSource('/api/stream');
		this.eventSource = es;

		es.onopen = () => this.syncInitialState();

		es.onerror = () => {
			if (es.readyState === EventSource.CLOSED && this.currentUserId) {
				if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
				this.reconnectTimeout = setTimeout(() => {
					if (this.currentUserId) this.connectSSE();
				}, 2000);
			}
		};

		es.onmessage = (event) => {
			let parsed: StreamEvent;
			try {
				parsed = JSON.parse(event.data) as StreamEvent;
			} catch {
				return;
			}
			switch (parsed.type) {
				case 'message':
					this.latestMessage = parsed.data;
					this.handleNewMessage(parsed.data);
					break;
				case 'message_updated':
					this.updatedMessage = parsed.data;
					break;
				case 'message_deleted':
					this.deletedMessage = parsed.data;
					break;
				case 'message_reaction':
					this.reactionUpdate = parsed.data;
					break;
				case 'chat_seen':
					this.markChatAsRead(parsed.data.chatId);
					break;
				case 'notification': {
					const incoming = parsed.data;
					const existingNotif = this.notifs.find((n) => n.id === incoming.id);
					if (existingNotif) {
						this.notifs = [incoming, ...this.notifs.filter((n) => n.id !== incoming.id)];
						if (existingNotif.isRead && !incoming.isRead) {
							this.unreadNotifsCount += 1;
						}
					} else {
						this.notifs = [incoming, ...this.notifs];
						if (!incoming.isRead) {
							this.unreadNotifsCount += 1;
						}
					}
					// Si on a été mentionné dans une conversation (entityId = "chat_<uuid>"),
					// on allume le badge chat même si la conversation est en sourdine.
					if (incoming.type === 'mention' && incoming.entityId?.startsWith('chat_')) {
						const chatId = incoming.entityId.slice('chat_'.length);
						if (chatId && !this.unreadChatIds.includes(chatId) && chatId !== this.activeChatId) {
							this.unreadChatIds = [...this.unreadChatIds, chatId];
						}
					}
					this.updateAppBadge();
					break;
				}
				case 'notification_deleted': {
					const notifId = parsed.data.id;
					const found = this.notifs.find((n) => n.id === notifId);
					if (found && !found.isRead) {
						this.unreadNotifsCount = Math.max(0, this.unreadNotifsCount - 1);
					}
					this.notifs = this.notifs.filter((n) => n.id !== notifId);
					this.updateAppBadge();
					break;
				}
				case 'user_banned':
					if (browser) {
						window.location.href = '/banned';
					}
					break;
			}
		};
	}

	private handleNewMessage(msg: ChatMessage) {
		if (msg.senderId === this.currentUserId || msg.chatId === this.activeChatId) return;
		// Si la discussion est en sourdine, pas de notification en bas (sauf si @mentionné géré via la notif de mention)
		if (this.mutedChatIds.includes(msg.chatId)) return;
		if (!this.unreadChatIds.includes(msg.chatId)) {
			this.unreadChatIds = [...this.unreadChatIds, msg.chatId];
			this.updateAppBadge();
		}
	}

	setChatMuted(chatId: string, isMuted: boolean) {
		if (isMuted) {
			if (!this.mutedChatIds.includes(chatId)) {
				this.mutedChatIds = [...this.mutedChatIds, chatId];
			}
			this.unreadChatIds = this.unreadChatIds.filter((id) => id !== chatId);
		} else {
			this.mutedChatIds = this.mutedChatIds.filter((id) => id !== chatId);
		}
		this.updateAppBadge();
	}

	markChatAsRead(chatId: string) {
		this.unreadChatIds = this.unreadChatIds.filter((id) => id !== chatId);
		this.updateAppBadge();
	}

	// ==========================================
	// MÉTHODES POUR LES NOTIFICATIONS (Encapsulation)
	// ==========================================

	markNotifsAsReadLocally() {
		this.notifs = this.notifs.map((n) => ({ ...n, isRead: true }));
		this.unreadNotifsCount = 0;
		this.updateAppBadge();
	}

	markNotifAsReadById(notifId: string) {
		const found = this.notifs.find((n) => n.id === notifId);
		if (found && !found.isRead) {
			found.isRead = true;
			this.unreadNotifsCount = Math.max(0, this.unreadNotifsCount - 1);
			this.updateAppBadge();
		}
	}

	markNotifsForEntityAsRead(entityId: string) {
		let decreased = 0;
		for (const n of this.notifs) {
			if (n.entityId === entityId && !n.isRead) {
				n.isRead = true;
				decreased++;
			}
		}
		if (decreased > 0) {
			this.unreadNotifsCount = Math.max(0, this.unreadNotifsCount - decreased);
			this.updateAppBadge();
		}
	}

	updateNotifActionState(notifId: string, state: 'accepted' | 'refused') {
		const idx = this.notifs.findIndex((n) => n.id === notifId);
		if (idx !== -1) {
			const updated = [...this.notifs];
			updated[idx].actionState = state;
			this.notifs = updated;
		}
	}

	clearNotifsLocally() {
		this.notifs = [];
		this.unreadNotifsCount = 0;
		this.updateAppBadge();
	}

	async loadMoreNotifs() {
		if (!this.hasMoreNotifs || this.notifs.length === 0) return;

		const oldestDate = this.notifs.reduce((oldest, n) =>
			new Date(n.createdAt) < new Date(oldest.createdAt) ? n : oldest
		).createdAt;

		const res = await fetch(`/api/notifications?cursor=${oldestDate}`);
		if (res.ok) {
			const result = await res.json();
			this.hasMoreNotifs = result.hasMore;

			const existingIds = new Set(this.notifs.map((n) => n.id));
			const newNotifs = result.notifications.filter((n: AppNotification) => !existingIds.has(n.id));

			this.notifs = [...this.notifs, ...newNotifs];
		}
	}

	destroy() {
		this.currentUserId = null;
		if (this.reconnectTimeout) {
			clearTimeout(this.reconnectTimeout);
			this.reconnectTimeout = null;
		}
		if (this.visibilityHandler && browser) {
			document.removeEventListener('visibilitychange', this.visibilityHandler);
			this.visibilityHandler = null;
		}
		if (this.eventSource) {
			this.eventSource.close();
			this.eventSource = null;
		}
		if (browser && 'clearAppBadge' in navigator) {
			navigator.clearAppBadge().catch(() => {});
		}
	}
}

export const globalStream = new GlobalStreamState();
