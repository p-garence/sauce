<!--
  @component SettingsPrivacy
  @domain settings/privacy
  @description Panneau de configuration de la confidentialité du compte utilisateur et de la visibilité rétroactive.
  @responsibilities
    - Configurer les toggles d'approbation d'abonnements et de messages avec sauvegarde réactive
    - Piloter la visibilité des abonnés / abonnements et l'autorisation des mentions
    - Intégrer la modification rétroactive de la visibilité des publications/stories
    - Intégrer la gestion des utilisateurs bloqués
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsToggle from '#lib/components/settings/ui/SettingsToggle.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { User, UserGroup } from '#lib/types/index.ts';
	import PrivacyRetroactiveCard from './privacy/PrivacyRetroactiveCard.svelte';
	import PrivacyBlockedUsersCard from './privacy/PrivacyBlockedUsersCard.svelte';

	type FormResult = { success?: boolean; message?: string } | null;

	type BlockedUserItem = {
		id: string;
		username: string | null;
		name: string | null;
		image: string | null;
		blockedAt: Date;
	};

	/**
	 * Propriétés du composant SettingsPrivacy
	 */
	interface Props {
		/** Utilisateur connecté */
		user: User;
		/** Retour de soumission de formulaire SvelteKit */
		form?: FormResult;
		/** Groupes de l'utilisateur pour le sélecteur rétroactif */
		groups?: UserGroup[];
		/** Utilisateurs bloqués par l'utilisateur connecté */
		blockedUsers?: BlockedUserItem[];
		/** Nombre d'anciens commentaires externes révoqués lors d'un passage en profil privé */
		revokedExternalCommentsCount?: number;
	}

	let {
		user,
		form,
		groups = [],
		blockedUsers = [],
		revokedExternalCommentsCount = 0
	}: Props = $props();
	let isRestoringComments = $state(false);

	let userGroups = $derived(
		groups && groups.length > 0 ? groups : (page.data?.userGroups as UserGroup[]) || []
	);

	// 1. Vérité serveur
	let serverIsPublicProfile = $derived(user.profileVisibility?.isPublicProfile !== false);
	let serverRequireFollow = $derived(user.profileVisibility?.requireFollowRequest ?? false);
	let serverRequireMessage = $derived(user.profileVisibility?.requireMessageApproval ?? false);
	let serverShowFollowers = $derived(user.profileVisibility?.showFollowers ?? true);
	let serverShowFollowing = $derived(user.profileVisibility?.showFollowing ?? true);
	let serverAllowMentions = $derived(user.profileVisibility?.allowMentions ?? true);

	// 2. Overrides optimistes locaux
	let optIsPublicProfile = $state<boolean | null>(null);
	let optRequireFollow = $state<boolean | null>(null);
	let optRequireMessage = $state<boolean | null>(null);
	let optShowFollowers = $state<boolean | null>(null);
	let optShowFollowing = $state<boolean | null>(null);
	let optAllowMentions = $state<boolean | null>(null);

	// 3. Fusion
	let isPublicProfile = $derived(
		optIsPublicProfile !== null ? optIsPublicProfile : serverIsPublicProfile
	);
	let requireFollowRequest = $derived(
		optRequireFollow !== null ? optRequireFollow : serverRequireFollow
	);
	let requireMessageApproval = $derived(
		optRequireMessage !== null ? optRequireMessage : serverRequireMessage
	);
	let showFollowers = $derived(optShowFollowers !== null ? optShowFollowers : serverShowFollowers);
	let showFollowing = $derived(optShowFollowing !== null ? optShowFollowing : serverShowFollowing);
	let allowMentions = $derived(optAllowMentions !== null ? optAllowMentions : serverAllowMentions);

	let effectiveRequireFollow = $derived(!isPublicProfile ? true : requireFollowRequest);

	let formRef = $state<HTMLFormElement | undefined>();

	function handleChange() {
		formRef?.requestSubmit();
	}
</script>

{#if form?.message}
	<div class={['alert-box', { error: !form.success, success: form.success }]}>
		{form.message}
	</div>
{/if}

<!-- BLOC 1 : Les Toggles Automatiques -->
<form
	bind:this={formRef}
	method="POST"
	action="?/updatePrivacyToggles"
	{@attach enhance(({ formData }) => {
		formData.set('isPublicProfile', String(isPublicProfile));
		formData.set('requireFollowRequest', String(effectiveRequireFollow));
		formData.set('showFollowers', String(showFollowers));
		formData.set('showFollowing', String(showFollowing));
		formData.set('requireMessageApproval', String(requireMessageApproval));
		formData.set('allowMentions', String(allowMentions));

		return async ({ update }) => {
			await update({ reset: false });
			optIsPublicProfile = null;
			optRequireFollow = null;
			optShowFollowers = null;
			optShowFollowing = null;
			optRequireMessage = null;
			optAllowMentions = null;
		};
	})}
>
	<SettingsCard
		title="Confidentialité du profil"
		description="Choisissez si votre profil est accessible publiquement ou réservé à vos abonnés approuvés."
	>
		<SettingsToggle
			title="Profil public"
			description="Si désactivé, seuls vos abonnés approuvés peuvent voir votre profil, vos publications et vos commentaires."
			checked={isPublicProfile}
			onchange={(e: Event) => {
				const nextPublic = (e.target as HTMLInputElement).checked;
				optIsPublicProfile = nextPublic;
				if (!nextPublic) {
					optRequireFollow = true;
				}
				handleChange();
			}}
		/>
	</SettingsCard>

	<SettingsCard
		title="Interactions et listes"
		description="Contrôlez les demandes d'abonnement, les messages directs et les informations visibles."
	>
		<SettingsToggle
			title="Approuver les abonnés"
			description={!isPublicProfile ? 'Activé automatiquement en mode profil privé.' : ''}
			checked={effectiveRequireFollow}
			disabled={!isPublicProfile}
			onchange={(e: Event) => {
				optRequireFollow = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
		<SettingsToggle
			title="Approuver les messages"
			checked={requireMessageApproval}
			onchange={(e: Event) => {
				optRequireMessage = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
		<SettingsToggle
			title="Montrer mes abonnés"
			checked={showFollowers}
			onchange={(e: Event) => {
				optShowFollowers = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
		<SettingsToggle
			title="Montrer mes abonnements"
			checked={showFollowing}
			onchange={(e: Event) => {
				optShowFollowing = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
		<SettingsToggle
			title="Autoriser les mentions (@)"
			checked={allowMentions}
			onchange={(e: Event) => {
				optAllowMentions = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
	</SettingsCard>
</form>

{#if isPublicProfile && revokedExternalCommentsCount > 0}
	<SettingsCard
		title="Commentaires sur d'autres instances"
		description="Lors de votre passage en profil privé, vos commentaires sur d'autres instances ont été retirés là-bas mais conservés en local."
	>
		<form
			method="POST"
			action="?/restoreExternalComments"
			class="restore-comments-form"
			{@attach enhance(() => {
				isRestoringComments = true;
				return async ({ update }) => {
					await update();
					isRestoringComments = false;
				};
			})}
		>
			<p class="restore-info">
				{revokedExternalCommentsCount} ancien{revokedExternalCommentsCount > 1 ? 's' : ''} commentaire{revokedExternalCommentsCount >
				1
					? 's'
					: ''} disponible{revokedExternalCommentsCount > 1 ? 's' : ''}.
			</p>
			<button type="submit" class="btn-restore-comments" disabled={isRestoringComments}>
				{isRestoringComments
					? 'Republication...'
					: 'Republier mes anciens commentaires sur les autres instances'}
			</button>
		</form>
	</SettingsCard>
{/if}

<!-- BLOC 2 : Actions rétroactives -->
<PrivacyRetroactiveCard {userGroups} />

<!-- BLOC 3 : Utilisateurs bloqués -->
<PrivacyBlockedUsersCard {blockedUsers} />

<style>
	.alert-box {
		padding: 12px;
		border-radius: 6px;
		margin-bottom: 16px;
		font-size: 0.9rem;
		border: 1px solid transparent;
	}
	.alert-box.success {
		background: #dcfce7;
		color: var(--success-text);
		border-color: var(--success-border);
	}
	.alert-box.error {
		background: #fee2e2;
		color: var(--danger-hover);
		border-color: var(--danger-border);
	}
	.restore-comments-form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.restore-info {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-secondary);
	}
	.btn-restore-comments {
		align-self: flex-start;
		padding: 9px 14px;
		border-radius: 8px;
		border: 1px solid #0f172a;
		background: #0f172a;
		color: #ffffff;
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}
	.btn-restore-comments:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
