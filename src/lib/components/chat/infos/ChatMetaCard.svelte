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
	import { formatUserHandle } from '$lib/utils/handle';
	import { globalStream } from '$lib/client/globalStreamState.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import FollowButton from '$lib/components/profile/FollowButton.svelte';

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
			? otherUser?.name || otherUser?.username || 'Utilisateur'
			: chat.name || 'Groupe'
	);
	let displayImage = $derived(chat.type === 'direct' ? otherUser?.image : null);
</script>

<section class="info-section">
	<div class="avatar-large">
		{#if displayImage}
			<img src={displayImage} alt={displayTitle} class="avatar-img" />
		{:else}
			<div class="avatar-placeholder">{displayTitle.charAt(0).toUpperCase()}</div>
		{/if}
	</div>

	{#if chat.type === 'group' && isAdmin && isEditingInfos}
		<form
			method="POST"
			action="?/updateGroup"
			class="edit-group-form"
			use:enhance={() => {
				isSubmitting = true;
				errorMessage = '';
				return async ({ result, update }) => {
					isSubmitting = false;
					if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
						errorMessage = (result.data?.error as string) || 'Erreur lors de la modification';
					} else {
						isEditingInfos = false;
					}
					await update({ reset: false });
				};
			}}
		>
			<label>
				Nom du groupe
				<input type="text" name="name" value={chat.name || ''} required disabled={isSubmitting} />
			</label>
			<label>
				Description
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
				Seuls les admins peuvent envoyer des messages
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
					Annuler
				</button>
				<button type="submit" class="btn-primary" disabled={isSubmitting}>Enregistrer</button>
			</div>
		</form>
	{:else}
		<div class="meta-display">
			<div class="title-row">
				<h2 class="chat-name">{displayTitle}</h2>
				{#if chat.isEncrypted}
					<span class="encrypted-pill" title="Discussion chiffrée">
						<Icon name="status.lock" size={14} />
						<span>Chiffré</span>
					</span>
				{/if}
			</div>

			{#if chat.type === 'direct' && otherUser}
				<span class="user-handle">{formatUserHandle(otherUser.username, page.url.host)}</span>
				{#if otherUser.bio}
					<p class="chat-desc">{otherUser.bio}</p>
				{/if}

				<div class="direct-actions-row">
					<a href={resolve(`/profil/${otherUser.username}`)} class="btn-profile">
						<Icon name="action.external" size={15} />
						<span>Voir le profil</span>
					</a>
					<FollowButton targetId={otherUser.id} variant="profile" />
				</div>
			{:else}
				<p class="chat-desc">{chat.description || 'Aucune description.'}</p>
				{#if chat.adminOnlyMessaging}
					<div class="readonly-badge">Lecture seule (Seuls les admins peuvent écrire)</div>
				{/if}

				{#if isAdmin}
					<button type="button" class="btn-edit" onclick={() => (isEditingInfos = true)}>
						<span class="icon"><Icon name="action.edit" size={16} /></span> Modifier les infos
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
		use:enhance={() => {
			globalStream.setChatMuted(chat.id, !isMuted);
			return async ({ update }) => {
				await update();
			};
		}}
	>
		<input type="hidden" name="mute" value={isMuted ? 'false' : 'true'} />
		<button type="submit" class="mute-btn-row">
			<div class="mute-icon-box">
				<Icon name={isMuted ? 'status.mute' : 'nav.notifications'} size={20} />
			</div>
			<div class="mute-text-box">
				<span class="mute-label">
					{isMuted ? 'Sourdine activée' : 'Notifications normales'}
				</span>
				<span class="mute-sublabel">
					{#if chat.type === 'group'}
						{isMuted
							? 'Aucune alerte pour ce groupe sauf si vous êtes mentionné (@)'
							: 'Vous recevez les alertes pour tous les messages du groupe'}
					{:else}
						{isMuted
							? 'Aucune notification pour les messages de cette conversation'
							: 'Vous recevez les notifications pour cette conversation'}
					{/if}
				</span>
			</div>
			<span class="mute-action-pill" class:is-muted={isMuted}>
				{isMuted ? 'Rétablir' : 'Couper'}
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

	.avatar-large {
		width: 100px;
		height: 100px;
		border-radius: 50%;
		overflow: hidden;
		background: #f1f5f9;
		border: 2px solid #eaeaea;
		flex-shrink: 0;
	}

	.avatar-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.avatar-placeholder {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 2.5rem;
		font-weight: bold;
		color: #94a3b8;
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
		color: #0f172a;
	}

	.encrypted-pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 3px 10px;
		border-radius: 16px;
		background: #dcfce7;
		color: #166534;
		font-size: 0.78rem;
		font-weight: 700;
	}

	.user-handle {
		font-size: 0.92rem;
		color: #64748b;
		font-weight: 500;
	}

	.chat-desc {
		margin: 0;
		font-size: 0.96rem;
		color: #475569;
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
		background: #f1f5f9;
		color: #0f172a;
		border: 1px solid #cbd5e1;
		font-size: 0.88rem;
		font-weight: 600;
		text-decoration: none;
		transition: all 0.2s;
	}

	.btn-profile:hover {
		background: #e2e8f0;
	}

	.readonly-badge {
		background: #fef08a;
		color: #854d0e;
		padding: 6px 12px;
		border-radius: 8px;
		font-size: 0.85rem;
		font-weight: bold;
		text-align: center;
	}

	.btn-edit {
		margin-top: 8px;
		background: #f1f5f9;
		color: #475569;
		border: 1px solid #cbd5e1;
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
		background: #e2e8f0;
		color: #1e293b;
	}

	.edit-group-form {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 12px;
		background: #f8fafc;
		padding: 16px;
		border-radius: 12px;
		border: 1px solid #e2e8f0;
		box-sizing: border-box;
	}

	.edit-group-form label {
		display: flex;
		flex-direction: column;
		font-size: 0.9rem;
		font-weight: 600;
		color: #475569;
		gap: 6px;
	}

	.edit-group-form input[type='text'],
	.edit-group-form textarea {
		padding: 10px 14px;
		border: 1px solid #cbd5e1;
		border-radius: 8px;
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
		color: #ef4444;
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
		background: white;
		border: 1px solid #cbd5e1;
		color: #475569;
		padding: 12px;
		border-radius: 8px;
		font-weight: bold;
		cursor: pointer;
	}

	.btn-primary {
		flex: 2;
		background: #0ea5e9;
		color: white;
		font-weight: bold;
		padding: 12px;
		border: none;
		border-radius: 8px;
		cursor: pointer;
		transition: background 0.2s;
	}

	.btn-primary:hover {
		background: #0284c7;
	}

	.btn-primary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.mute-section {
		background: #f8fafc;
		border-radius: 12px;
		border: 1px solid #e2e8f0;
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
		background: #f1f5f9;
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
		color: #1e293b;
	}

	.mute-sublabel {
		font-size: 0.8rem;
		color: #64748b;
	}

	.mute-action-pill {
		font-size: 0.8rem;
		font-weight: 600;
		padding: 4px 10px;
		border-radius: 12px;
		background: #e2e8f0;
		color: #475569;
		flex-shrink: 0;
	}

	.mute-action-pill.is-muted {
		background: #e0f2fe;
		color: #0369a1;
	}
</style>
