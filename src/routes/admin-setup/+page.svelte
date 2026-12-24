<!--
  @component AdminSetupPage
  @domain admin
  @description Assistant d'initialisation de l'instance en 5 étapes : compte super-utilisateur, identité (icône, nom, description, règles), visibilité et instances amies, services et sauvegardes automatiques, algorithmes.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import '$lib/styles/admin-setup.css';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const TOTAL_STEPS = 5;
	const STEP_LABELS = ['Super-admin', 'Identité', 'Réseau', 'Services', 'Algorithmes'];

	let step = $state(1);
	let loading = $state(false);
	let stepError = $state('');

	// Étape 1 : Compte super-utilisateur
	let setupTokenInput = $state('');
	let username = $state('');
	// svelte-ignore state_referenced_locally
	let identifier = $state(data.initialEmail || '');
	let secretKey = $state('');

	// Étape 2 : Identité de l'instance
	// svelte-ignore state_referenced_locally
	let instanceName = $state(data.defaultInstanceName || 'Sauce et Ail');
	// svelte-ignore state_referenced_locally
	let instanceDescription = $state(data.defaultInstanceDescription || '');
	let instanceRules = $state('');
	let iconPreviewUrl = $state<string | null>(null);

	// Étape 3 : Visibilité & Réseau
	let visibilityMode = $state<'public' | 'private'>('public');

	// Étape 4 : Sauvegardes automatiques (tiroir dépliable)
	let backupEnabled = $state(false);
	let backupName = $state('Sauvegarde Cloud');
	let webdavUrl = $state('');
	let webdavUsername = $state('');
	let webdavPassword = $state('');
	let backupFrequency = $state<'daily' | 'weekly' | 'manual'>('daily');
	let backupRetention = $state(7);

	// Étape 5 : Algorithmes
	let recoEnabled = $state(false);
	// svelte-ignore state_referenced_locally
	let recoMode = $state<'managed' | 'custom'>(data.managedRecoAvailable ? 'managed' : 'custom');
	let recoName = $state('Serveur de recommandation');
	let recoUrl = $state('');
	let recoToken = $state('');

	let effectiveRecoEnabled = $derived(visibilityMode === 'public' && recoEnabled);

	$effect(() => {
		if (form && 'step' in form && typeof form.step === 'number') {
			step = form.step;
		}
	});

	onDestroy(() => {
		if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
	});

	function handleIconChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (iconPreviewUrl) {
			URL.revokeObjectURL(iconPreviewUrl);
			iconPreviewUrl = null;
		}
		if (file) {
			iconPreviewUrl = URL.createObjectURL(file);
		}
	}

	function validateStep(currentStep: number): string | null {
		if (currentStep === 1) {
			if (data.requiresToken && !data.hasValidToken && !setupTokenInput.trim()) {
				return "Veuillez saisir le jeton d'initialisation.";
			}
			const cleanUser = username.trim();
			if (cleanUser.length < 3) {
				return "Le nom d'utilisateur doit contenir au moins 3 caractères.";
			}
			if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUser)) {
				return "Le nom d'utilisateur ne peut contenir que des lettres, chiffres, points, tirets et underscores.";
			}
			const cleanEmail = identifier.trim();
			if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
				return 'Veuillez saisir une adresse e-mail valide.';
			}
			if (secretKey.length < 8) {
				return 'Le mot de passe doit comporter au moins 8 caractères.';
			}
		} else if (currentStep === 2) {
			if (instanceName.trim().length < 2) {
				return "Le nom de l'instance doit contenir au moins 2 caractères.";
			}
		} else if (currentStep === 4 && backupEnabled) {
			if (!webdavUrl.trim() || !webdavUsername.trim() || !webdavPassword.trim()) {
				return 'Renseignez l’URL, l’identifiant et le mot de passe WebDAV (ou désactivez les sauvegardes automatiques).';
			}
		} else if (currentStep === 5 && effectiveRecoEnabled) {
			const needsCustom = !data.managedRecoAvailable || recoMode === 'custom';
			if (needsCustom && (!recoUrl.trim() || !recoToken.trim())) {
				return "Renseignez l'URL et le jeton d'API du serveur social_reco (ou désactivez les algorithmes).";
			}
		}
		return null;
	}

	function goNext() {
		stepError = '';
		const err = validateStep(step);
		if (err) {
			stepError = err;
			return;
		}
		if (step < TOTAL_STEPS) {
			step += 1;
		}
	}

	function goPrev() {
		stepError = '';
		if (step > 1) {
			step -= 1;
		}
	}
</script>

<main class="admin-setup-container">
	<div class="admin-setup-card">
		<header class="admin-setup-header">
			<h1>Initialisation du serveur</h1>
			<p class="admin-setup-subtitle">
				Étape {step} sur {TOTAL_STEPS} — {STEP_LABELS[step - 1]}
			</p>
			<div class="admin-setup-stepper" aria-label="Progression">
				{#each STEP_LABELS as label, idx (label)}
					<div
						class="admin-setup-step-dot"
						class:active={step === idx + 1}
						class:done={step > idx + 1}
					>
						<span class="dot-num">{idx + 1}</span>
						<span class="dot-label">{label}</span>
					</div>
				{/each}
			</div>
		</header>

		{#if form?.message}
			<div class="error-box" role="alert">{form.message}</div>
		{/if}
		{#if stepError}
			<div class="error-box" role="alert">{stepError}</div>
		{/if}

		<form
			method="POST"
			enctype="multipart/form-data"
			novalidate
			use:enhance={({ cancel }) => {
				stepError = '';
				const err = validateStep(5);
				if (err) {
					stepError = err;
					cancel();
					return;
				}
				loading = true;
				return async ({ update }) => {
					await update();
					loading = false;
				};
			}}
		>
			<input type="hidden" name="backupEnabled" value={backupEnabled ? 'true' : 'false'} />
			<input type="hidden" name="recoEnabled" value={effectiveRecoEnabled ? 'true' : 'false'} />
			<input type="hidden" name="recoMode" value={recoMode} />

			<!-- ÉTAPE 1 : COMPTE SUPER-UTILISATEUR -->
			<section class="step-section" hidden={step !== 1}>
				<div class="info-banner">
					<strong>Compte super-utilisateur</strong>
					<p>
						Ce premier compte est l'administrateur fondateur (super-utilisateur) de votre instance :
						il dispose de l'ensemble des droits de configuration, de modération et de gestion du
						serveur.
					</p>
				</div>

				{#if data.requiresToken}
					{#if data.hasValidToken}
						<input type="hidden" name="setupToken" value={data.setupToken} />
					{:else}
						<div class="token-notice">
							Cette instance est protégée par un jeton d'initialisation. Ouvrez le lien fourni dans
							votre espace hébergeur ou saisissez le jeton ci-dessous.
						</div>
						<div class="input-group">
							<label for="setupToken">Jeton d'initialisation</label>
							<input
								id="setupToken"
								name="setupToken"
								type="password"
								bind:value={setupTokenInput}
							/>
						</div>
					{/if}
				{/if}

				<div class="input-group">
					<label for="username">Nom d'utilisateur</label>
					<input id="username" name="username" type="text" bind:value={username} />
				</div>

				<div class="input-group">
					<label for="identifier">Adresse e-mail</label>
					<input id="identifier" name="identifier" type="email" bind:value={identifier} />
				</div>

				<div class="input-group">
					<label for="secretKey">Mot de passe (8 caractères minimum)</label>
					<input id="secretKey" name="secretKey" type="password" bind:value={secretKey} />
				</div>
			</section>

			<!-- ÉTAPE 2 : IDENTITÉ DE L'INSTANCE -->
			<section class="step-section" hidden={step !== 2}>
				<p class="section-intro">
					Personnalisez l'identité de votre réseau. Tous ces champs restent modifiables à tout
					moment dans les paramètres d'administration.
				</p>

				<div class="input-group">
					<label for="instanceIcon">Icône de l'instance (optionnel)</label>
					<div class="icon-row">
						{#if iconPreviewUrl}
							<img src={iconPreviewUrl} alt="Aperçu de l'icône" class="icon-preview" />
						{:else}
							<div class="icon-placeholder">Par défaut</div>
						{/if}
						<input
							id="instanceIcon"
							name="instanceIcon"
							type="file"
							accept="image/png,image/jpeg,image/webp,image/svg+xml"
							onchange={handleIconChange}
						/>
					</div>
					<span class="field-hint">
						Devient le logo, le favicon du navigateur et l'icône de l'application installée.
					</span>
				</div>

				<div class="input-group">
					<label for="instanceName">Nom de l'instance</label>
					<input
						id="instanceName"
						name="instanceName"
						type="text"
						maxlength="80"
						bind:value={instanceName}
					/>
				</div>

				<div class="input-group">
					<label for="instanceDescription">Description</label>
					<textarea
						id="instanceDescription"
						name="instanceDescription"
						rows="3"
						maxlength="300"
						placeholder="Courte présentation de votre instance..."
						bind:value={instanceDescription}></textarea>
				</div>

				<div class="input-group">
					<label for="instanceRules">Règles d'utilisation (optionnel)</label>
					<textarea
						id="instanceRules"
						name="instanceRules"
						rows="4"
						maxlength="8000"
						placeholder="Ex : Respect mutuel, pas de spam... (modifiable plus tard)"
						bind:value={instanceRules}></textarea>
				</div>
			</section>

			<!-- ÉTAPE 3 : VISIBILITÉ & RÉSEAU -->
			<section class="step-section" hidden={step !== 3}>
				<p class="section-intro">
					Choisissez si votre instance est ouverte sur le réseau fédéré Sauce et Ail ou totalement
					privée.
				</p>

				<div class="choice-grid">
					<label class="choice-card" class:selected={visibilityMode === 'public'}>
						<input type="radio" name="visibilityMode" value="public" bind:group={visibilityMode} />
						<div class="choice-body">
							<strong>Instance publique</strong>
							<span>
								Les posts publics sont visibles sur le web et votre serveur peut fédérer avec
								d'autres instances.
							</span>
						</div>
					</label>

					<label class="choice-card" class:selected={visibilityMode === 'private'}>
						<input type="radio" name="visibilityMode" value="private" bind:group={visibilityMode} />
						<div class="choice-body">
							<strong>Instance privée</strong>
							<span>
								Fonctionne en vase clos : réservée à vos membres, sans aucune communication
								extérieure.
							</span>
						</div>
					</label>
				</div>

				{#if visibilityMode === 'public'}
					<div class="friends-box">
						<h3>Demander des instances amies</h3>
						{#if data.directoryInstances.length > 0}
							<p class="field-hint">
								Sélectionnez des instances de l'annuaire Sauce et Ail pour leur envoyer
								automatiquement une demande d'amitié :
							</p>
							<div class="directory-list">
								{#each data.directoryInstances as inst (inst.domain)}
									<label class="directory-item">
										<input type="checkbox" name="friendDomains" value={inst.domain} />
										<div class="directory-meta">
											<strong>{inst.displayName}</strong>
											<span class="domain-tag">{inst.domain}</span>
											{#if inst.description}
												<span class="dir-desc">{inst.description}</span>
											{/if}
										</div>
									</label>
								{/each}
							</div>
						{:else}
							<p class="field-hint">
								Aucune autre instance publique n'est listée dans l'annuaire pour le moment. Vous
								pourrez ajouter des instances amies à tout moment dans
								<strong>Admin → Fédération</strong>.
							</p>
						{/if}
					</div>
				{/if}
			</section>

			<!-- ÉTAPE 4 : SERVICES & SAUVEGARDES -->
			<section class="step-section" hidden={step !== 4}>
				<p class="section-intro">
					Vérifiez l'état des services système et activez si vous le souhaitez les sauvegardes
					automatiques.
				</p>

				<div class="status-list">
					<div class="status-row">
						<div>
							<strong>Notifications push (VAPID)</strong>
							<span class="field-hint">
								Permet d'envoyer des alertes mobiles et bureau aux membres.
							</span>
						</div>
						<span class="badge" class:badge-ok={data.pushConfigured}>
							{data.pushConfigured ? 'Fonctionnelles' : 'Non configurées (.env)'}
						</span>
					</div>

					<div class="status-row">
						<div>
							<strong>E-mails de récupération (SMTP)</strong>
							<span class="field-hint">
								Permet la réinitialisation de mot de passe par e-mail.
							</span>
						</div>
						<span class="badge" class:badge-ok={data.smtpConfigured}>
							{data.smtpConfigured ? 'Fonctionnels' : 'Non configurés (.env)'}
						</span>
					</div>
				</div>

				{#if !data.pushConfigured || !data.smtpConfigured}
					<p class="env-note">
						Les clés VAPID et les identifiants SMTP se configurent actuellement dans le fichier
						<code>.env</code> du serveur.
					</p>
				{/if}

				<div class="drawer-block">
					<label class="toggle-row">
						<input type="checkbox" bind:checked={backupEnabled} />
						<span>
							<strong>Activer les sauvegardes automatiques (WebDAV)</strong>
							<small>Nextcloud, kDrive ou tout espace WebDAV chiffré.</small>
						</span>
					</label>

					{#if backupEnabled}
						<div class="drawer-body">
							<div class="input-group">
								<label for="backupName">Nom de la sauvegarde</label>
								<input id="backupName" name="backupName" type="text" bind:value={backupName} />
							</div>
							<div class="input-group">
								<label for="webdavUrl">URL WebDAV</label>
								<input
									id="webdavUrl"
									name="webdavUrl"
									type="url"
									placeholder="https://cloud.exemple.org/remote.php/dav/files/user/backups"
									bind:value={webdavUrl}
								/>
							</div>
							<div class="two-cols">
								<div class="input-group">
									<label for="webdavUsername">Identifiant WebDAV</label>
									<input
										id="webdavUsername"
										name="webdavUsername"
										type="text"
										bind:value={webdavUsername}
									/>
								</div>
								<div class="input-group">
									<label for="webdavPassword">Mot de passe / Token</label>
									<input
										id="webdavPassword"
										name="webdavPassword"
										type="password"
										bind:value={webdavPassword}
									/>
								</div>
							</div>
							<div class="two-cols">
								<div class="input-group">
									<label for="backupFrequency">Fréquence</label>
									<select id="backupFrequency" name="backupFrequency" bind:value={backupFrequency}>
										<option value="daily">Quotidienne</option>
										<option value="weekly">Hebdomadaire</option>
										<option value="manual">Manuelle uniquement</option>
									</select>
								</div>
								<div class="input-group">
									<label for="backupRetention">Nombre de copies conservées</label>
									<input
										id="backupRetention"
										name="backupRetention"
										type="number"
										min="1"
										max="60"
										bind:value={backupRetention}
									/>
								</div>
							</div>
						</div>
					{/if}
				</div>
			</section>

			<!-- ÉTAPE 5 : ALGORITHMES -->
			<section class="step-section" hidden={step !== 5}>
				{#if visibilityMode === 'private'}
					<div class="info-banner">
						<strong>Algorithmes désactivés en mode privé</strong>
						<p>
							Votre instance est configurée en mode privé (isolée) : les moteurs de recommandation
							externes ne sont pas utilisés afin de préserver son isolation. Vous pourrez modifier
							ce choix plus tard si vous passez l'instance en mode public.
						</p>
					</div>
				{:else}
					<p class="section-intro">
						Les algorithmes de recommandation sont optionnels et restent désactivés par défaut tant
						que vous ne les activez pas.
					</p>

					<div class="drawer-block">
						<label class="toggle-row">
							<input type="checkbox" bind:checked={recoEnabled} />
							<span>
								<strong>Activer les algorithmes de recommandation</strong>
								<small>
									Rend le Store d'algorithmes accessible aux membres dans leurs paramètres.
								</small>
							</span>
						</label>

						{#if recoEnabled}
							<div class="drawer-body">
								{#if data.managedRecoAvailable}
									<div class="choice-grid">
										<label class="choice-card" class:selected={recoMode === 'managed'}>
											<input type="radio" value="managed" bind:group={recoMode} />
											<div class="choice-body">
												<strong>Serveur Sauce et Ail (inclus)</strong>
												<span>{data.managedRecoUrl} — prêt à l'emploi sans configuration.</span>
											</div>
										</label>
										<label class="choice-card" class:selected={recoMode === 'custom'}>
											<input type="radio" value="custom" bind:group={recoMode} />
											<div class="choice-body">
												<strong>Autre serveur social_reco</strong>
												<span>Saisir l'adresse et le jeton d'un serveur externe.</span>
											</div>
										</label>
									</div>
								{/if}

								{#if !data.managedRecoAvailable || recoMode === 'custom'}
									<div class="input-group">
										<label for="recoName">Nom du serveur</label>
										<input id="recoName" name="recoName" type="text" bind:value={recoName} />
									</div>
									<div class="input-group">
										<label for="recoUrl">URL du serveur social_reco</label>
										<input
											id="recoUrl"
											name="recoUrl"
											type="url"
											placeholder="https://reco.sauce-et-ail.org"
											bind:value={recoUrl}
										/>
									</div>
									<div class="input-group">
										<label for="recoToken">Jeton d'API (RECO_API_TOKEN)</label>
										<input
											id="recoToken"
											name="recoToken"
											type="password"
											placeholder="Clé secrète Bearer du serveur social_reco"
											bind:value={recoToken}
										/>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</section>

			<footer class="actions-bar">
				{#if step > 1}
					<button type="button" class="btn-secondary" onclick={goPrev} disabled={loading}>
						Précédent
					</button>
				{:else}
					<span></span>
				{/if}

				{#if step < TOTAL_STEPS}
					<button type="button" class="btn-primary" onclick={goNext}>Suivant</button>
				{:else}
					<button type="submit" class="btn-primary" disabled={loading}>
						{loading ? 'Création...' : "Terminer et créer l'instance"}
					</button>
				{/if}
			</footer>
		</form>
	</div>
</main>
