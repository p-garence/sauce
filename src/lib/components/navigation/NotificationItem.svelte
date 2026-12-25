<script lang="ts">
	/**
	 * @component NotificationItem
	 * @domain Navigation / Notifications
	 * @description Élément individuel ou groupé d'une notification dans le menu déroulant
	 * @responsibilities
	 * - Afficher l'avatar de l'acteur (ou les avatars empilés si agrégation)
	 * - Générer le lien de redirection contextuel (profil, publication, story, chat)
	 * - Formater le message textuel selon le type et le nombre d'acteurs
	 * - Gérer les interactions de demande de suivi (Accepter / Refuser)
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { AppNotification, NotificationActorData } from '#lib/types/index.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import FormattedDate from '#lib/components/ui/FormattedDate.svelte';
	import { t } from '#lib/i18n/index.ts';

	export interface GroupedNotification {
		id: string;
		groupKey: string;
		type: AppNotification['type'];
		isRead: boolean;
		createdAt: string;
		entityId: string | null;
		actionState: string | null;
		content: string | null;
		actors: NotificationActorData[];
		totalCount: number;
		singleNotif: AppNotification;
	}

	interface Props {
		/** Notification groupée à afficher */
		item: GroupedNotification;
		/** Callback lors du clic sur Accepter ou Refuser une demande de suivi */
		onRequest?: (e: MouseEvent, notif: AppNotification, action: 'accept' | 'refuse') => void;
		/** Callback lors du clic sur la notification */
		onItemClick?: () => void;
	}

	let { item, onRequest, onItemClick }: Props = $props();

	function getNotifLink(notifItem: GroupedNotification): string {
		if (notifItem.type === 'follow' && notifItem.actionState === 'pending') {
			const sessionUsername = page.data.sessionUser?.username || '';
			return resolve(`profil/${sessionUsername}/invites`);
		}
		if (notifItem.content?.includes('story') && notifItem.entityId) {
			return resolve(`story/${notifItem.entityId}`);
		}
		if ((notifItem.type === 'like' || notifItem.type === 'comment') && notifItem.entityId) {
			return resolve(`post/${notifItem.entityId}`);
		}
		if (notifItem.type === 'system' && notifItem.entityId) {
			return resolve(`post/${notifItem.entityId}`);
		}
		if (notifItem.type === 'mention' && notifItem.entityId) {
			if (notifItem.entityId.startsWith('chat_') || notifItem.content?.includes('message')) {
				return resolve(`chat/${notifItem.entityId.replace(/^chat_/, '')}`);
			}
			return resolve(`post/${notifItem.entityId}`);
		}
		if (notifItem.actors[0]?.username) return resolve(`profil/${notifItem.actors[0].username}`);
		return resolve('flux');
	}

	function getMessage(notifItem: GroupedNotification): string {
		const isStory = notifItem.content?.includes('story');
		const someone = t('feed.notifications.someone');
		const anotherPerson = t('feed.notifications.anotherPerson');
		const names = notifItem.actors.map((a) => a.name || a.username || someone);
		const first =
			names[0] ||
			notifItem.singleNotif.actor?.name ||
			notifItem.singleNotif.actor?.username ||
			someone;

		switch (notifItem.type) {
			case 'like': {
				const target = isStory
					? t('feed.notifications.targetStory')
					: t('feed.notifications.targetPost');
				const count = notifItem.actors.length;
				if (count <= 1) return t('feed.notifications.likeOne', { first, target });
				if (count === 2) {
					return t('feed.notifications.likeTwo', {
						first,
						second: names[1] || anotherPerson,
						target
					});
				}
				return t('feed.notifications.likeMany', { first, count: count - 1, target });
			}

			case 'comment': {
				const uniqueCommentersCount = notifItem.actors.length;
				if (uniqueCommentersCount <= 1) {
					if (notifItem.totalCount <= 1) {
						return t('feed.notifications.commentOne', { first, content: notifItem.content || '' });
					}
					return t('feed.notifications.commentMultiple', { first });
				}
				if (uniqueCommentersCount === 2) {
					return t('feed.notifications.commentTwo', {
						first,
						second: names[1] || anotherPerson
					});
				}
				return t('feed.notifications.commentMany', {
					first,
					count: uniqueCommentersCount - 1
				});
			}

			case 'follow': {
				if (notifItem.actionState === 'pending') {
					return notifItem.content
						? `${first} ${notifItem.content}`
						: t('feed.notifications.followPending', { first });
				}
				const count = notifItem.actors.length;
				if (count <= 1) {
					return notifItem.content
						? `${first} ${notifItem.content}`
						: t('feed.notifications.followOne', { first });
				}
				if (count === 2) {
					return t('feed.notifications.followTwo', {
						first,
						second: names[1] || anotherPerson
					});
				}
				return t('feed.notifications.followMany', { first, count: count - 1 });
			}

			case 'mention': {
				if (notifItem.totalCount === 1) {
					return t('feed.notifications.mentionOne', {
						first,
						content: notifItem.content || t('feed.notifications.mentionDefaultTarget')
					});
				}
				return t('feed.notifications.mentionMany', { first });
			}

			case 'system':
				return notifItem.content || t('feed.notifications.systemDefault');

			default:
				return t('feed.notifications.genericDefault');
		}
	}
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
	href={getNotifLink(item)}
	class="notif-item {!item.isRead ? 'unread' : ''}"
	onclick={() => onItemClick?.()}
>
	<!-- Avatars simples ou empilés si plusieurs acteurs -->
	<div class={['avatar-container', { 'avatar-stacked': item.actors.length > 1 }]}>
		{#if item.type === 'system'}
			<div class="avatar avatar-server">
				<Icon name="status.server" size={18} />
			</div>
		{:else if item.actors.length > 1}
			<Avatar
				src={item.actors[0]?.image}
				name={item.actors[0]?.name}
				username={item.actors[0]?.username}
				alt=""
				size="30px"
				class="avatar-front"
			/>
			<Avatar
				src={item.actors[1]?.image}
				name={item.actors[1]?.name}
				username={item.actors[1]?.username}
				alt=""
				size="26px"
				class="avatar-back"
			/>
		{:else}
			<Avatar
				src={item.actors[0]?.image}
				name={item.actors[0]?.name}
				username={item.actors[0]?.username}
				alt=""
				size="40px"
			/>
		{/if}

		<!-- Petite pastille du type d'action -->
		<span class="type-icon-badge">
			{#if item.type === 'like'}
				<Icon name="action.like" size={12} color="#ef4444" />
			{:else if item.type === 'comment'}
				<Icon name="action.comment" size={12} />
			{:else if item.type === 'follow'}
				<Icon name="status.users" size={12} />
			{:else if item.type === 'mention'}
				<Icon name="action.comment" size={12} />
			{:else if item.type === 'system'}
				<Icon name="status.server" size={12} />
			{:else}
				<Icon name="nav.notifications" size={12} />
			{/if}
		</span>
	</div>

	<div class="notif-content">
		<p>{getMessage(item)}</p>

		{#if item.type === 'follow' && item.actionState === 'pending'}
			<div class="notif-actions">
				<button
					type="button"
					class="btn-accept"
					onclick={(e) => onRequest?.(e, item.singleNotif, 'accept')}
				>
					{t('feed.notifications.accept')}
				</button>
				<button
					type="button"
					class="btn-refuse"
					onclick={(e) => onRequest?.(e, item.singleNotif, 'refuse')}
				>
					{t('feed.notifications.refuse')}
				</button>
			</div>
		{:else if item.actionState === 'accepted'}
			<span class="status-feedback accepted">{t('feed.notifications.accepted')}</span>
		{:else if item.actionState === 'refused'}
			<span class="status-feedback refused">{t('feed.notifications.refused')}</span>
		{/if}

		<FormattedDate date={item.createdAt} class="time" />
	</div>
</a>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	.notif-item {
		display: flex;
		gap: 12px;
		padding: 14px 16px;
		border-bottom: 1px solid #f9f9f9;
		text-decoration: none;
		color: inherit;
		transition: background 0.2s;
		position: relative;
	}
	.notif-item:hover {
		background: var(--bg-page);
	}
	.notif-item.unread {
		background: var(--accent-soft);
	}
	.notif-item.unread::before {
		content: '';
		width: 8px;
		height: 8px;
		background: var(--accent);
		border-radius: 50%;
		position: absolute;
		left: 6px;
		top: 20px;
	}

	/* Avatar container & stacking */
	.avatar-container {
		position: relative;
		width: 44px;
		height: 44px;
		flex-shrink: 0;
		margin-left: 6px;
	}

	.avatar-server {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--text-primary);
		color: #38bdf8;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.avatar-stacked :global(.avatar-front) {
		position: absolute;
		bottom: 0;
		left: 0;
		border: 2px solid var(--bg-surface);
		z-index: 2;
	}

	.avatar-stacked :global(.avatar-back) {
		position: absolute;
		top: 0;
		right: 0;
		border: 2px solid var(--bg-surface);
		opacity: 0.85;
		z-index: 1;
	}

	.type-icon-badge {
		position: absolute;
		bottom: -2px;
		right: -2px;
		font-size: 0.72rem;
		background: var(--bg-surface);
		border-radius: 50%;
		width: 18px;
		height: 18px;
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow: var(--shadow-sm);
		z-index: 3;
	}

	.notif-content {
		flex: 1;
		font-size: 0.9rem;
		line-height: 1.4;
		min-width: 0;
	}
	.notif-content p {
		margin: 0;
		color: var(--text-secondary);
		word-break: break-word;
	}
	.notif-content :global(.time) {
		display: block;
		font-size: 0.75rem;
		color: var(--text-faint);
		margin-top: 4px;
	}

	.notif-actions {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}
	.notif-actions button {
		padding: 6px 12px;
		border-radius: var(--radius-sm);
		font-size: 0.8rem;
		font-weight: bold;
		cursor: pointer;
		border: none;
	}
	.btn-accept {
		background: var(--accent);
		color: var(--text-on-accent);
	}
	.btn-accept:hover {
		background: var(--accent-hover);
	}
	.btn-refuse {
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong) !important;
	}
	.btn-refuse:hover {
		background: var(--bg-hover);
	}

	.status-feedback {
		font-size: 0.8rem;
		font-weight: bold;
		margin-top: 4px;
		display: inline-block;
	}
	.status-feedback.accepted {
		color: var(--success-text);
	}
	.status-feedback.refused {
		color: var(--danger);
	}
</style>
