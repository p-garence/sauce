<!--
  @component SettingsNotifications
  @domain settings
  @description Section des paramètres de notifications in-app et Web Push (abonnement et test d'appareil).
-->
<script lang="ts">
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsToggle from '#lib/components/settings/ui/SettingsToggle.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import type { User } from '#lib/types/index.ts';
	import {
		getPushSubscriptionState,
		subscribeToPush,
		unsubscribeFromPush
	} from '#lib/client/api/pushNotifications.ts';
	import { t } from '#lib/i18n/index.ts';

	type FormResult = { success?: boolean; message?: string } | null;
	let {
		user,
		form
	}: {
		user: User;
		form?: FormResult;
	} = $props();

	// 1. Vérité serveur des préférences de compte
	let serverMessage = $derived(user.notificationSettings?.message ?? true);
	let serverFollow = $derived(user.notificationSettings?.follow ?? true);
	let serverComment = $derived(user.notificationSettings?.comment ?? true);
	let serverLike = $derived(user.notificationSettings?.like ?? true);

	// 2. Overrides optimistes locaux
	let optMessage = $state<boolean | null>(null);
	let optFollow = $state<boolean | null>(null);
	let optComment = $state<boolean | null>(null);
	let optLike = $state<boolean | null>(null);

	// 3. Fusion
	let message = $derived(optMessage !== null ? optMessage : serverMessage);
	let follow = $derived(optFollow !== null ? optFollow : serverFollow);
	let comment = $derived(optComment !== null ? optComment : serverComment);
	let like = $derived(optLike !== null ? optLike : serverLike);

	let formRef = $state<HTMLFormElement | undefined>();

	// Déclenche la sauvegarde silencieuse au clic
	function handleChange() {
		formRef?.requestSubmit();
	}

	// 4. Gestion Web Push par appareil
	let pushSupported = $state(true);
	let iosNeedsInstall = $state(false);
	let pushPermission = $state<NotificationPermission>('default');
	let pushSubscribed = $state(false);
	let isTogglingPush = $state(false);
	let pushFeedback = $state<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

	onMount(async () => {
		const state = await getPushSubscriptionState();
		pushSupported = state.isSupported;
		iosNeedsInstall = state.isIosNeedsInstall;
		pushPermission = state.permission;
		pushSubscribed = state.isSubscribed;
	});

	async function handlePushToggle() {
		if (isTogglingPush) return;
		isTogglingPush = true;
		pushFeedback = null;

		try {
			if (pushSubscribed) {
				const res = await unsubscribeFromPush();
				if (res.success) {
					pushSubscribed = false;
					pushFeedback = {
						type: 'info',
						message: res.message || t('settings.notifications.disabledFallback')
					};
				} else {
					pushFeedback = {
						type: 'error',
						message: res.message || t('settings.notifications.disableErrorFallback')
					};
				}
			} else {
				const res = await subscribeToPush();
				if (res.success) {
					pushSubscribed = true;
					pushPermission = 'granted';
					pushFeedback = {
						type: 'success',
						message: res.message || t('settings.notifications.enabledFallback')
					};
				} else {
					pushFeedback = {
						type: 'error',
						message: res.message || t('settings.notifications.enableErrorFallback')
					};
				}
			}
		} finally {
			isTogglingPush = false;
		}
	}
</script>

{#if form?.message}
	<div class={['alert-box', { error: !form.success, success: form.success }]}>
		{form.message}
	</div>
{/if}

<!-- SECTION 1 : Activation Push sur cet appareil -->
<SettingsCard
	title={t('settings.notifications.deviceCardTitle')}
	description={t('settings.notifications.deviceCardDesc')}
>
	{#if pushFeedback}
		<div
			class={[
				'alert-box',
				{
					error: pushFeedback.type === 'error',
					success: pushFeedback.type === 'success',
					info: pushFeedback.type === 'info'
				}
			]}
		>
			{pushFeedback.message}
		</div>
	{/if}

	{#if iosNeedsInstall}
		<div class="ios-install-box">
			<span class="ios-icon"><Icon name="nav.notifications" size={22} /></span>
			<div class="ios-content">
				<strong>{t('settings.notifications.iosInstallTitle')}</strong>
				<p>
					{t('settings.notifications.iosInstallPrefix')}
					<strong>{t('settings.notifications.iosShareButton')}</strong>
					{t('settings.notifications.iosInstallMiddle')}
					<strong>{t('settings.notifications.iosAddToHome')}</strong>.
				</p>
			</div>
		</div>
	{:else if !pushSupported}
		<div class="alert-box error">
			{t('settings.notifications.unsupportedError')}
		</div>
	{:else if pushPermission === 'denied'}
		<div class="alert-box error">
			{t('settings.notifications.deniedError')}
		</div>
	{:else}
		<SettingsToggle
			title={t('settings.notifications.enableOnDeviceTitle')}
			description={pushSubscribed
				? t('settings.notifications.enableOnDeviceDescOn')
				: t('settings.notifications.enableOnDeviceDescOff')}
			checked={pushSubscribed}
			onchange={handlePushToggle}
		/>
	{/if}
</SettingsCard>

<div style="height: 16px;"></div>

<!-- SECTION 2 : Préférences par type de notification -->
<form
	bind:this={formRef}
	method="POST"
	action="?/updateNotificationToggles"
	{@attach enhance(({ formData }) => {
		const hasAny = message || follow || comment || like;
		formData.set('all', String(hasAny));
		formData.set('message', String(message));
		formData.set('follow', String(follow));
		formData.set('comment', String(comment));
		formData.set('like', String(like));

		return async ({ update }) => {
			await update({ reset: false });
			optMessage = null;
			optFollow = null;
			optComment = null;
			optLike = null;
		};
	})}
>
	<SettingsCard
		title={t('settings.notifications.categoriesCardTitle')}
		description={t('settings.notifications.categoriesCardDesc')}
	>
		<SettingsToggle
			title={t('settings.notifications.messagesTitle')}
			description={t('settings.notifications.messagesDesc')}
			checked={message}
			onchange={(e: Event) => {
				optMessage = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>

		<SettingsToggle
			title={t('settings.notifications.followsTitle')}
			description={t('settings.notifications.followsDesc')}
			checked={follow}
			onchange={(e: Event) => {
				optFollow = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>

		<SettingsToggle
			title={t('settings.notifications.commentsTitle')}
			description={t('settings.notifications.commentsDesc')}
			checked={comment}
			onchange={(e: Event) => {
				optComment = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>

		<SettingsToggle
			title={t('settings.notifications.likesTitle')}
			description={t('settings.notifications.likesDesc')}
			checked={like}
			onchange={(e: Event) => {
				optLike = (e.target as HTMLInputElement).checked;
				handleChange();
			}}
		/>
	</SettingsCard>
</form>

<style>
	.ios-install-box {
		display: flex;
		gap: 12px;
		padding: 14px;
		border-radius: var(--radius-md);
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		color: var(--text-secondary);
		margin-bottom: 8px;
	}
	.ios-icon {
		font-size: 1.5rem;
		flex-shrink: 0;
	}
	.ios-content strong {
		display: block;
		font-size: 0.95rem;
		color: var(--text-primary);
		margin-bottom: 4px;
	}
	.ios-content p {
		font-size: 0.85rem;
		margin: 0;
		line-height: 1.4;
	}
</style>
