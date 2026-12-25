<!--
  @component AdminSetupPage
  @domain admin
  @description Assistant d'initialisation de l'instance en 5 étapes : compte super-utilisateur, identité (icône, nom, description, règles), visibilité et instances amies, services et sauvegardes automatiques, algorithmes.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import {
		i18nStore,
		normalizeInstanceDefaultLocale,
		SUPPORTED_LOCALES,
		t
	} from '#lib/i18n/index.ts';
	import '#lib/styles/admin-setup.css';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// svelte-ignore state_referenced_locally
	if (data.i18nAdminMessages) {
		i18nStore.mergeNamespace(data.i18nAdminMessages, true);
	}

	$effect(() => {
		if (data.i18nAdminMessages) {
			i18nStore.mergeNamespace(data.i18nAdminMessages, true);
		}
	});

	const TOTAL_STEPS = 5;
	const STEP_LABELS = $derived([
		t('admin.setup.stepSuperAdmin'),
		t('admin.setup.stepIdentity'),
		t('admin.setup.stepNetwork'),
		t('admin.setup.stepServices'),
		t('admin.setup.stepAlgorithms')
	]);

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
	// svelte-ignore state_referenced_locally
	let defaultLocale = $state(normalizeInstanceDefaultLocale(data.defaultInstanceLocale));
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
				return t('admin.setup.errTokenRequired');
			}
			const cleanUser = username.trim();
			if (cleanUser.length < 3) {
				return t('admin.setup.errUsernameMin');
			}
			if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUser)) {
				return t('admin.setup.errUsernameChars');
			}
			const cleanEmail = identifier.trim();
			if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
				return t('admin.setup.errEmailInvalid');
			}
			if (secretKey.length < 8) {
				return t('admin.setup.errPasswordMin');
			}
		} else if (currentStep === 2) {
			if (instanceName.trim().length < 2) {
				return t('admin.setup.errInstanceNameMin');
			}
		} else if (currentStep === 4 && backupEnabled) {
			if (!webdavUrl.trim() || !webdavUsername.trim() || !webdavPassword.trim()) {
				return t('admin.setup.errWebdavIncomplete');
			}
		} else if (currentStep === 5 && effectiveRecoEnabled) {
			const needsCustom = !data.managedRecoAvailable || recoMode === 'custom';
			if (needsCustom && (!recoUrl.trim() || !recoToken.trim())) {
				return t('admin.setup.errRecoIncomplete');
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
			<h1>{t('admin.setup.title')}</h1>
			<p class="admin-setup-subtitle">
				{t('admin.setup.stepProgress', {
					step,
					total: TOTAL_STEPS,
					label: STEP_LABELS[step - 1]
				})}
			</p>
			<div class="admin-setup-stepper" aria-label={t('admin.setup.progressAria')}>
				{#each STEP_LABELS as label, idx (idx)}
					<div class={['admin-setup-step-dot', { active: step === idx + 1, done: step > idx + 1 }]}>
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
			{@attach enhance(({ cancel }) => {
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
			})}
		>
			<input type="hidden" name="backupEnabled" value={backupEnabled ? 'true' : 'false'} />
			<input type="hidden" name="recoEnabled" value={effectiveRecoEnabled ? 'true' : 'false'} />
			<input type="hidden" name="recoMode" value={recoMode} />

			<!-- ÉTAPE 1 : COMPTE SUPER-UTILISATEUR -->
			<section class="step-section" hidden={step !== 1}>
				<div class="info-banner">
					<strong>{t('admin.setup.superAdminTitle')}</strong>
					<p>
						{t('admin.setup.superAdminDesc')}
					</p>
				</div>

				{#if data.requiresToken}
					{#if data.hasValidToken}
						<input type="hidden" name="setupToken" value={data.setupToken} />
					{:else}
						<div class="token-notice">
							{t('admin.setup.tokenNotice')}
						</div>
						<div class="input-group">
							<label for="setupToken">{t('admin.setup.setupTokenLabel')}</label>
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
					<label for="username">{t('admin.setup.usernameLabel')}</label>
					<input id="username" name="username" type="text" bind:value={username} />
				</div>

				<div class="input-group">
					<label for="identifier">{t('admin.setup.emailLabel')}</label>
					<input id="identifier" name="identifier" type="email" bind:value={identifier} />
				</div>

				<div class="input-group">
					<label for="secretKey">{t('admin.setup.passwordLabel')}</label>
					<input id="secretKey" name="secretKey" type="password" bind:value={secretKey} />
				</div>
			</section>

			<!-- ÉTAPE 2 : IDENTITÉ DE L'INSTANCE -->
			<section class="step-section" hidden={step !== 2}>
				<p class="section-intro">
					{t('admin.setup.identityIntro')}
				</p>

				<div class="input-group">
					<label for="instanceIcon">{t('admin.setup.instanceIconLabel')}</label>
					<div class="icon-row">
						{#if iconPreviewUrl}
							<img
								src={iconPreviewUrl}
								alt={t('admin.setup.iconPreviewAlt')}
								class="icon-preview"
							/>
						{:else}
							<div class="icon-placeholder">{t('admin.setup.iconDefaultPlaceholder')}</div>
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
						{t('admin.setup.instanceIconHint')}
					</span>
				</div>

				<div class="input-group">
					<label for="instanceName">{t('admin.setup.instanceNameLabel')}</label>
					<input
						id="instanceName"
						name="instanceName"
						type="text"
						maxlength="80"
						bind:value={instanceName}
					/>
				</div>

				<div class="input-group">
					<label for="instanceDescription">{t('admin.setup.instanceDescLabel')}</label>
					<textarea
						id="instanceDescription"
						name="instanceDescription"
						rows="3"
						maxlength="300"
						placeholder={t('admin.setup.instanceDescPlaceholder')}
						bind:value={instanceDescription}></textarea>
				</div>

				<div class="input-group">
					<label for="defaultLocale">{t('admin.general.defaultLocaleLabel')}</label>
					<select id="defaultLocale" name="defaultLocale" bind:value={defaultLocale}>
						{#each SUPPORTED_LOCALES as loc (loc.code)}
							<option value={loc.code}>{loc.nativeLabel}</option>
						{/each}
						<option value="auto">{t('common.languages.auto')}</option>
					</select>
					<span class="field-hint">{t('admin.general.defaultLocaleHint')}</span>
				</div>

				<div class="input-group">
					<label for="instanceRules">{t('admin.setup.instanceRulesLabel')}</label>
					<textarea
						id="instanceRules"
						name="instanceRules"
						rows="4"
						maxlength="8000"
						placeholder={t('admin.setup.instanceRulesPlaceholder')}
						bind:value={instanceRules}></textarea>
				</div>
			</section>

			<!-- ÉTAPE 3 : VISIBILITÉ & RÉSEAU -->
			<section class="step-section" hidden={step !== 3}>
				<p class="section-intro">
					{t('admin.setup.networkIntro')}
				</p>

				<div class="choice-grid">
					<label class={['choice-card', { selected: visibilityMode === 'public' }]}>
						<input type="radio" name="visibilityMode" value="public" bind:group={visibilityMode} />
						<div class="choice-body">
							<strong>{t('admin.setup.publicTitle')}</strong>
							<span>
								{t('admin.setup.publicDesc')}
							</span>
						</div>
					</label>

					<label class={['choice-card', { selected: visibilityMode === 'private' }]}>
						<input type="radio" name="visibilityMode" value="private" bind:group={visibilityMode} />
						<div class="choice-body">
							<strong>{t('admin.setup.privateTitle')}</strong>
							<span>
								{t('admin.setup.privateDesc')}
							</span>
						</div>
					</label>
				</div>

				{#if visibilityMode === 'public'}
					<div class="friends-box">
						<h3>{t('admin.setup.friendsTitle')}</h3>
						{#if data.directoryInstances.length > 0}
							<p class="field-hint">
								{t('admin.setup.friendsHint')}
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
								{t('admin.setup.friendsEmptyPrefix')}
								<strong>{t('admin.setup.friendsEmptyPath')}</strong>.
							</p>
						{/if}
					</div>
				{/if}
			</section>

			<!-- ÉTAPE 4 : SERVICES & SAUVEGARDES -->
			<section class="step-section" hidden={step !== 4}>
				<p class="section-intro">
					{t('admin.setup.servicesIntro')}
				</p>

				<div class="status-list">
					<div class="status-row">
						<div>
							<strong>{t('admin.setup.pushTitle')}</strong>
							<span class="field-hint">
								{t('admin.setup.pushDesc')}
							</span>
						</div>
						<span class={['badge', { 'badge-ok': data.pushConfigured }]}>
							{data.pushConfigured ? t('admin.setup.pushOk') : t('admin.setup.pushMissing')}
						</span>
					</div>

					<div class="status-row">
						<div>
							<strong>{t('admin.setup.smtpTitle')}</strong>
							<span class="field-hint">
								{t('admin.setup.smtpDesc')}
							</span>
						</div>
						<span class={['badge', { 'badge-ok': data.smtpConfigured }]}>
							{data.smtpConfigured ? t('admin.setup.smtpOk') : t('admin.setup.smtpMissing')}
						</span>
					</div>
				</div>

				{#if !data.pushConfigured || !data.smtpConfigured}
					<p class="env-note">
						{t('admin.setup.envNotePrefix')}
						<code>.env</code>
						{t('admin.setup.envNoteSuffix')}
					</p>
				{/if}

				<div class="drawer-block">
					<label class="toggle-row">
						<input type="checkbox" bind:checked={backupEnabled} />
						<span>
							<strong>{t('admin.setup.backupToggleTitle')}</strong>
							<small>{t('admin.setup.backupToggleDesc')}</small>
						</span>
					</label>

					{#if backupEnabled}
						<div class="drawer-body">
							<div class="input-group">
								<label for="backupName">{t('admin.setup.backupNameLabel')}</label>
								<input id="backupName" name="backupName" type="text" bind:value={backupName} />
							</div>
							<div class="input-group">
								<label for="webdavUrl">{t('admin.setup.webdavUrlLabel')}</label>
								<input
									id="webdavUrl"
									name="webdavUrl"
									type="url"
									placeholder={t('admin.setup.webdavUrlPlaceholder')}
									bind:value={webdavUrl}
								/>
							</div>
							<div class="two-cols">
								<div class="input-group">
									<label for="webdavUsername">{t('admin.setup.webdavUsernameLabel')}</label>
									<input
										id="webdavUsername"
										name="webdavUsername"
										type="text"
										bind:value={webdavUsername}
									/>
								</div>
								<div class="input-group">
									<label for="webdavPassword">{t('admin.setup.webdavPasswordLabel')}</label>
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
									<label for="backupFrequency">{t('admin.setup.backupFrequencyLabel')}</label>
									<select id="backupFrequency" name="backupFrequency" bind:value={backupFrequency}>
										<option value="daily">{t('admin.setup.freqDaily')}</option>
										<option value="weekly">{t('admin.setup.freqWeekly')}</option>
										<option value="manual">{t('admin.setup.freqManual')}</option>
									</select>
								</div>
								<div class="input-group">
									<label for="backupRetention">{t('admin.setup.backupRetentionLabel')}</label>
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
						<strong>{t('admin.setup.recoPrivateTitle')}</strong>
						<p>
							{t('admin.setup.recoPrivateDesc')}
						</p>
					</div>
				{:else}
					<p class="section-intro">
						{t('admin.setup.recoIntro')}
					</p>

					<div class="drawer-block">
						<label class="toggle-row">
							<input type="checkbox" bind:checked={recoEnabled} />
							<span>
								<strong>{t('admin.setup.recoToggleTitle')}</strong>
								<small>
									{t('admin.setup.recoToggleDesc')}
								</small>
							</span>
						</label>

						{#if recoEnabled}
							<div class="drawer-body">
								{#if data.managedRecoAvailable}
									<div class="choice-grid">
										<label class={['choice-card', { selected: recoMode === 'managed' }]}>
											<input type="radio" value="managed" bind:group={recoMode} />
											<div class="choice-body">
												<strong>{t('admin.setup.recoManagedTitle')}</strong>
											</div>
										</label>
										<label class={['choice-card', { selected: recoMode === 'custom' }]}>
											<input type="radio" value="custom" bind:group={recoMode} />
											<div class="choice-body">
												<strong>{t('admin.setup.recoCustomTitle')}</strong>
												<span>{t('admin.setup.recoCustomDesc')}</span>
											</div>
										</label>
									</div>
								{/if}

								{#if !data.managedRecoAvailable || recoMode === 'custom'}
									<div class="input-group">
										<label for="recoName">{t('admin.setup.recoNameLabel')}</label>
										<input id="recoName" name="recoName" type="text" bind:value={recoName} />
									</div>
									<div class="input-group">
										<label for="recoUrl">{t('admin.setup.recoUrlLabel')}</label>
										<input
											id="recoUrl"
											name="recoUrl"
											type="url"
											placeholder="https://reco.sauce-et-ail.org"
											bind:value={recoUrl}
										/>
									</div>
									<div class="input-group">
										<label for="recoToken">{t('admin.setup.recoTokenLabel')}</label>
										<input
											id="recoToken"
											name="recoToken"
											type="password"
											placeholder={t('admin.setup.recoTokenPlaceholder')}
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
						{t('admin.setup.prevButton')}
					</button>
				{:else}
					<span></span>
				{/if}

				{#if step < TOTAL_STEPS}
					<button type="button" class="btn-primary" onclick={goNext}>
						{t('admin.setup.nextButton')}
					</button>
				{:else}
					<button type="submit" class="btn-primary" disabled={loading}>
						{loading ? t('admin.setup.creating') : t('admin.setup.finishButton')}
					</button>
				{/if}
			</footer>
		</form>
	</div>
</main>
