<!--
  @component SetupPrivacyStep
  @domain setup
  @description Étape 2 de l'onboarding : configuration de la confidentialité initiale du compte.
  @responsibilities
    - Ajuster la politique d'approbation manuelle des abonnés
    - Ajuster la politique d'approbation des messages directs
    - Définir la visibilité publique des listes d'abonnés et d'abonnements
    - Piloter la navigation précédente ou suivante
-->
<script lang="ts">
	import SettingsToggle from '$lib/components/settings/ui/SettingsToggle.svelte';

	/**
	 * Propriétés du composant SetupPrivacyStep
	 */
	interface Props {
		/** Profil public (visible hors abonnés) */
		isPublicProfile?: boolean;
		/** Nécessite une approbation manuelle pour s'abonner */
		requireFollowRequest: boolean;
		/** Nécessite une approbation manuelle pour recevoir des messages de non-abonnés */
		requireMessageApproval: boolean;
		/** Afficher la liste des abonnés sur le profil public */
		showFollowers: boolean;
		/** Afficher la liste des abonnements sur le profil public */
		showFollowing: boolean;
		/** Callback pour revenir à l'étape précédente */
		onPrev: () => void;
		/** Callback pour passer à l'étape suivante */
		onNext: () => void;
	}

	let {
		isPublicProfile = $bindable(true),
		requireFollowRequest = $bindable(false),
		requireMessageApproval = $bindable(false),
		showFollowers = $bindable(true),
		showFollowing = $bindable(true),
		onPrev,
		onNext
	}: Props = $props();

	function handlePublicProfileChange(e: Event) {
		const nextPublic = (e.target as HTMLInputElement).checked;
		isPublicProfile = nextPublic;
		if (!nextPublic) {
			requireFollowRequest = true;
		}
	}
</script>

<div class="step-content">
	<h2 class="title">Confidentialité</h2>
	<p class="subtitle">Ces paramètres restent modifiables à tout moment.</p>

	<div class="privacy-group">
		<span class="group-label">Visibilité du profil</span>
		<SettingsToggle
			title="Profil public"
			description="Si désactivé, seuls vos abonnés approuvés peuvent voir votre profil, vos publications et vos commentaires."
			checked={isPublicProfile}
			onchange={handlePublicProfileChange}
		/>
	</div>

	<div class="privacy-group">
		<span class="group-label">Interactions & listes</span>
		<SettingsToggle
			title="Approuver les abonnés"
			description={!isPublicProfile ? 'Activé automatiquement en mode profil privé.' : ''}
			checked={!isPublicProfile ? true : requireFollowRequest}
			disabled={!isPublicProfile}
			onchange={(e: Event) => {
				requireFollowRequest = (e.target as HTMLInputElement).checked;
			}}
		/>
		<SettingsToggle title="Approuver les messages" bind:checked={requireMessageApproval} />
		<SettingsToggle title="Montrer mes abonnés" bind:checked={showFollowers} />
		<SettingsToggle title="Montrer mes abonnements" bind:checked={showFollowing} />
	</div>

	<div class="actions space-between">
		<button type="button" class="btn-secondary" onclick={onPrev}>Retour</button>
		<button type="button" class="btn-primary" onclick={onNext}>Suivant</button>
	</div>
</div>

<style>
	.privacy-group {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 20px;
		padding: 12px 14px;
		border: 1px solid var(--border-default);
		border-radius: 10px;
		background: var(--bg-page);
	}

	.group-label {
		font-size: 0.78rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		margin-bottom: 4px;
	}
</style>
