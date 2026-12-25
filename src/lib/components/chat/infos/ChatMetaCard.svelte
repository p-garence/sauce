<script lang="ts">
	/**
	 * @component ChatMetaCard
	 * @domain chat
	 * @description Présentation et gestion des métadonnées d'une conversation (directe 1v1 ou groupe) et de la sourdine.
	 *
	 * @responsibilities
	 * - En 1v1 : afficher l'avatar, le nom, le pseudo, la bio et le bouton "Voir le profil".
	 * - En groupe : afficher et permettre de modifier le nom, la description et le mode lecture seule.
	 * - Permettre l'activation/désactivation de la sourdine des notifications via `?/toggleMute`.
	 */

	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatUserHandle } from '#lib/utils/handle.ts';
	import { globalStream } from '#lib/client/stores/globalStreamState.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import FollowButton from '#lib/components/profile/FollowButton.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Métadonnées de la conversation */
		chat: {
			id: string;
			type: 'direct' | 'group';
			name: string | null;
			description: string | null;
			adminOnlyMessaging?: boolean;
			isEncrypted?: boolean;
		};
		/** Informations de l'interlocuteur (pour une conversation directe) */
		otherUser?: {
			id: string;
			name: string | null;
			username: string;
			image: string | null;
			bio: string | null;
		} | null;
		/** L'utilisateur courant est-il administrateur (pour un groupe) */
		isAdmin?: boolean;
		/** La discussion est-elle actuellement en sourdine pour cet utilisateur */
		isMuted?: boolean;
	}

	let { chat, otherUser = null, isAdmin = false, isMuted = false }: Props = $props();

	let isEditingInfos = $state(false);
	let isSubmitting = $state(false);
	let errorMessage = $state('');

	let displayTitle = $derived(
		chat.type === 'direct'
			? otherUser?.name || otherUser?.username || t('chat.infos.defaultUser')
			: chat.name || t('chat.infos.defaultGroup')
	);
	let displayImage = $derived(chat.type === 'direct' ? otherUser?.image : null);
</script>

<section class="info-section">
	<Avatar
		src={displayImage}
		name={displayTitle}
		alt={displayTitle}
		size="100px"
		class="chat-meta-avatar"
	/>

	{#if chat.type === 'group' && isAdmin && isEditingInfos}
		<form
			method="POST"
			action="?/updateGroup"
			class="edit-group-form"
			{@attach enhance(() => {
				isSubmitting = true;
				errorMessage = '';
				return async ({ result, update }) => {
					isSubmitting = false;
					if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
						errorMessage = (result.data?.error as string) || t('chat.infos.updateGroupError');
					} else {
						isEditingInfos = false;
					}
					await update({ reset: false });
				};
			})}
		>
			<label>
				{t('chat.infos.groupNameLabel')}
				<input type="text" name="name" value={chat.name || ''} required disabled={isSubmitting} />
			</label>
			<label>
				{t('chat.infos.descriptionLabel')}
				<textarea name="description" rows="3" disabled={isSubmitting}
					>{chat.description || ''}</textarea
				>
			</label>

			<label class="checkbox-label">
				<input
					type="checkbox"
					name="adminOnlyMessaging"
					value="true"
					checked={chat.adminOnlyMessaging}
					disabled={isSubmitting}
				/>
				{t('chat.infos.adminOnlyLabel')}
			</label>

			{#if errorMessage}
				<div class="error-msg">{errorMessage}</div>
			{/if}

			<div class="form-actions">
				<button
					type="button"
					class="btn-cancel"
					onclick={() => (isEditingInfos = false)}
					disabled={isSubmitting}
				>
					{t('common.actions.cancel')}
				</button>
				<button type="submit" class="btn-primary" disabled={isSubmitting}>
					{t('chat.infos.save')}
				</button>
			</div>
		</form>
	{:else}
		<div class="meta-display">
			<div class="title-row">
				<h2 class="chat-name">{displayTitle}</h2>
				{#if chat.isEncrypted}
					<span class="encrypted-pill" title={t('chat.inbox.encryptedBadgeTitle')}>
						<Icon name="status.lock" size={14} />
						<span>{t('chat.infos.encryptedPill')}</span>
					</span>
				{/if}
			</div>

			{#if chat.type === 'direct' && otherUser}
				<span class="user-handle">{formatUserHandle(otherUser.username, page.url.host)}</span>
				{#if otherUser.bio}
					<p class="chat-desc">{otherUser.bio}</p>
				{/if}

				<div class="direct-actions-row">
					<a href={resolve(`profil/${otherUser.username}`)} class="btn-profile">
						<Icon name="action.external" size={15} />
						<span>{t('chat.infos.viewProfile')}</span>
					</a>
					<FollowButton targetId={otherUser.id} variant="profile" />
				</div>
			{:else}
				<p class="chat-desc">{chat.description || t('chat.infos.noDescription')}</p>
				{#if chat.adminOnlyMessaging}
					<div class="readonly-badge">{t('chat.infos.readonlyBadge')}</div>
				{/if}

				{#if isAdmin}
					<button type="button" class="btn-edit" onclick={() => (isEditingInfos = true)}>
						<span class="icon"><Icon name="action.edit" size={16} /></span>
						{t('chat.infos.editInfos')}
					</button>
				{/if}
			{/if}
		</div>
	{/if}
</section>

<!-- SOURDINE DE LA DISCUSSION -->
<section class="mute-section">
	<form
		method="POST"
		action="?/toggleMute"
		{@attach enhance(() => {
			globalStream.setChatMuted(chat.id, !isMuted);
			return async ({ update }) => {
				await update();
			};
		})}
	>
		<input type="hidden" name="mute" value={isMuted ? 'false' : 'true'} />
		<button type="submit" class="mute-btn-row">
			<div class="mute-icon-box">
				<Icon name={isMuted ? 'status.mute' : 'nav.notifications'} size={20} />
			</div>
			<div class="mute-text-box">
				<span class="mute-label">
					{isMuted ? t('chat.infos.muteActive') : t('chat.infos.notificationsNormal')}
				</span>
				<span class="mute-sublabel">
					{#if chat.type === 'group'}
						{isMuted ? t('chat.infos.muteGroupSublabelOn') : t('chat.infos.muteGroupSublabelOff')}
					{:else}
						{isMuted ? t('chat.infos.muteDirectSublabelOn') : t('chat.infos.muteDirectSublabelOff')}
					{/if}
				</span>
			</div>
			<span class={['mute-action-pill', { 'is-muted': isMuted }]}>
				{isMuted ? t('chat.infos.muteActionRestore') : t('chat.infos.muteActionMute')}
			</span>
		</button>
	</form>
</section>

<style>
	.info-section {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 16px;
		width: 100%;
		box-sizing: border-box;
	}

	:global(.chat-meta-avatar) {
		border: 2px solid var(--border-subtle);
	}

	.meta-display {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: 100%;
	}

	.title-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.chat-name {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 800;
		text-align: center;
		color: var(--text-primary);
	}

	.encrypted-pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 3px 10px;
		border-radius: var(--radius-xl);
		background: var(--success-soft);
		color: var(--success-text);
		font-size: 0.78rem;
		font-weight: 700;
	}

	.user-handle {
		font-size: 0.92rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.chat-desc {
		margin: 0;
		font-size: 0.96rem;
		color: var(--text-secondary);
		text-align: center;
		max-width: 460px;
		line-height: 1.45;
	}

	.direct-actions-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		margin-top: 8px;
		flex-wrap: wrap;
	}

	.btn-profile {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 16px;
		border-radius: 20px;
		background: var(--bg-subtle);
		color: var(--text-primary);
		border: 1px solid var(--border-strong);
		font-size: 0.88rem;
		font-weight: 600;
		text-decoration: none;
		transition: all 0.2s;
	}

	.btn-profile:hover {
		background: var(--bg-hover);
	}

	.readonly-badge {
		background: #fef08a;
		color: var(--warning-text);
		padding: 6px 12px;
		border-radius: var(--radius-md);
		font-size: 0.85rem;
		font-weight: bold;
		text-align: center;
	}

	.btn-edit {
		margin-top: 8px;
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: 1px solid var(--border-strong);
		padding: 6px 14px;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.btn-edit:hover {
		background: var(--bg-hover);
		color: var(--text-heading);
	}

	.edit-group-form {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 12px;
		background: var(--bg-page);
		padding: 16px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--border-default);
		box-sizing: border-box;
	}

	.edit-group-form label {
		display: flex;
		flex-direction: column;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--text-secondary);
		gap: 6px;
	}

	.edit-group-form input[type='text'],
	.edit-group-form textarea {
		padding: 10px 14px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 1rem;
		font-family: inherit;
	}

	.checkbox-label {
		display: flex;
		flex-direction: row !important;
		align-items: center;
		gap: 8px !important;
		font-weight: 500 !important;
		cursor: pointer;
		margin-top: 8px;
	}

	.checkbox-label input[type='checkbox'] {
		width: 18px;
		height: 18px;
		margin: 0;
		cursor: pointer;
	}

	.error-msg {
		color: var(--danger);
		font-size: 0.9rem;
		font-weight: 600;
		text-align: center;
	}

	.form-actions {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}

	.btn-cancel {
		flex: 1;
		background: var(--bg-surface);
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
		padding: 12px;
		border-radius: var(--radius-md);
		font-weight: bold;
		cursor: pointer;
	}

	.mute-section {
		background: var(--bg-page);
		border-radius: var(--radius-lg);
		border: 1px solid var(--border-default);
		overflow: hidden;
		width: 100%;
		box-sizing: border-box;
	}

	.mute-btn-row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		padding: 12px 14px;
		background: none;
		border: none;
		text-align: left;
		cursor: pointer;
		color: inherit;
		font-family: inherit;
		transition: background 0.15s;
	}

	.mute-btn-row:hover {
		background: var(--bg-subtle);
	}

	.mute-icon-box {
		font-size: 1.4rem;
		line-height: 1;
		flex-shrink: 0;
	}

	.mute-text-box {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
	}

	.mute-label {
		font-weight: 600;
		font-size: 0.95rem;
		color: var(--text-heading);
	}

	.mute-sublabel {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.mute-action-pill {
		font-size: 0.8rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: var(--radius-lg);
		background: var(--bg-hover);
		color: var(--text-secondary);
		flex-shrink: 0;
	}

	.mute-action-pill.is-muted {
		background: var(--accent-soft);
		color: var(--accent-text);
	}
</style>
