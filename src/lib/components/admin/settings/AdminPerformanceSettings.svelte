<!--
  @component AdminPerformanceSettings
  @domain admin
  @description Gestion des seuils de pagination, des limites de requêtes et de protection contre les abus (anti-DoS).
  @responsibilities
    - Configurer les volumes d'éléments chargés par défilement (posts, chat, commentaires, etc.).
    - Ajuster les plafonds stricts pour préserver les performances du serveur.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { InstancePerformanceSettings } from '#lib/types/index.ts';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		/** Paramètres de performance actuels de l'instance */
		performanceSettings: InstancePerformanceSettings;
	}

	let { performanceSettings }: Props = $props();
	let isSaving = $state(false);

	// svelte-ignore state_referenced_locally
	let postsPerScroll = $state(performanceSettings.postsPerScroll);
	// svelte-ignore state_referenced_locally
	let postsPerGrid = $state(performanceSettings.postsPerGrid);
	// svelte-ignore state_referenced_locally
	let commentsPerLoad = $state(performanceSettings.commentsPerLoad);
	// svelte-ignore state_referenced_locally
	let messagesPerChat = $state(performanceSettings.messagesPerChat);
	// svelte-ignore state_referenced_locally
	let notificationsPerLoad = $state(performanceSettings.notificationsPerLoad);
	// svelte-ignore state_referenced_locally
	let trendingTagsLimit = $state(performanceSettings.trendingTagsLimit);
	// svelte-ignore state_referenced_locally
	let usersPerPage = $state(performanceSettings.usersPerPage);
	// svelte-ignore state_referenced_locally
	let adminItemsPerPage = $state(performanceSettings.adminItemsPerPage);
	// svelte-ignore state_referenced_locally
	let maxPostsPerRequest = $state(performanceSettings.maxPostsPerRequest);
	// svelte-ignore state_referenced_locally
	let maxCommentsPerRequest = $state(performanceSettings.maxCommentsPerRequest);
	// svelte-ignore state_referenced_locally
	let maxCommentLength = $state(performanceSettings.maxCommentLength);
	// svelte-ignore state_referenced_locally
	let maxUsersSearchLimit = $state(performanceSettings.maxUsersSearchLimit);

	$effect(() => {
		postsPerScroll = performanceSettings.postsPerScroll;
		postsPerGrid = performanceSettings.postsPerGrid;
		commentsPerLoad = performanceSettings.commentsPerLoad;
		messagesPerChat = performanceSettings.messagesPerChat;
		notificationsPerLoad = performanceSettings.notificationsPerLoad;
		trendingTagsLimit = performanceSettings.trendingTagsLimit;
		usersPerPage = performanceSettings.usersPerPage;
		adminItemsPerPage = performanceSettings.adminItemsPerPage;
		maxPostsPerRequest = performanceSettings.maxPostsPerRequest;
		maxCommentsPerRequest = performanceSettings.maxCommentsPerRequest;
		maxCommentLength = performanceSettings.maxCommentLength;
		maxUsersSearchLimit = performanceSettings.maxUsersSearchLimit;
	});
</script>

<div class="settings-card">
	<div class="card-header">
		<h2 class="card-title">{t('admin.performance.cardTitle')}</h2>
		<p class="card-description">
			{t('admin.performance.cardDesc')}
		</p>
	</div>

	<form
		method="POST"
		action="?/savePerformance"
		{@attach enhance(() => {
			isSaving = true;
			return async ({ update }) => {
				await update({ reset: false });
				isSaving = false;
			};
		})}
		class="settings-form"
	>
		<div class="form-grid">
			<div class="form-group">
				<label for="postsPerScroll" class="form-label">
					{t('admin.performance.postsPerScrollLabel')}
				</label>
				<input
					type="number"
					id="postsPerScroll"
					name="postsPerScroll"
					class="form-input"
					min="1"
					max="50"
					bind:value={postsPerScroll}
					required
				/>
				<span class="field-hint">{t('admin.performance.postsPerScrollHint')}</span>
			</div>

			<div class="form-group">
				<label for="postsPerGrid" class="form-label">
					{t('admin.performance.postsPerGridLabel')}
				</label>
				<input
					type="number"
					id="postsPerGrid"
					name="postsPerGrid"
					class="form-input"
					min="1"
					max="50"
					bind:value={postsPerGrid}
					required
				/>
				<span class="field-hint">{t('admin.performance.postsPerGridHint')}</span>
			</div>

			<div class="form-group">
				<label for="commentsPerLoad" class="form-label">
					{t('admin.performance.commentsPerLoadLabel')}
				</label>
				<input
					type="number"
					id="commentsPerLoad"
					name="commentsPerLoad"
					class="form-input"
					min="1"
					max="50"
					bind:value={commentsPerLoad}
					required
				/>
				<span class="field-hint">{t('admin.performance.commentsPerLoadHint')}</span>
			</div>

			<div class="form-group">
				<label for="messagesPerChat" class="form-label">
					{t('admin.performance.messagesPerChatLabel')}
				</label>
				<input
					type="number"
					id="messagesPerChat"
					name="messagesPerChat"
					class="form-input"
					min="5"
					max="100"
					bind:value={messagesPerChat}
					required
				/>
				<span class="field-hint">{t('admin.performance.messagesPerChatHint')}</span>
			</div>

			<div class="form-group">
				<label for="notificationsPerLoad" class="form-label">
					{t('admin.performance.notificationsPerLoadLabel')}
				</label>
				<input
					type="number"
					id="notificationsPerLoad"
					name="notificationsPerLoad"
					class="form-input"
					min="5"
					max="50"
					bind:value={notificationsPerLoad}
					required
				/>
				<span class="field-hint">{t('admin.performance.notificationsPerLoadHint')}</span>
			</div>

			<div class="form-group">
				<label for="trendingTagsLimit" class="form-label">
					{t('admin.performance.trendingTagsLimitLabel')}
				</label>
				<input
					type="number"
					id="trendingTagsLimit"
					name="trendingTagsLimit"
					class="form-input"
					min="1"
					max="30"
					bind:value={trendingTagsLimit}
					required
				/>
				<span class="field-hint">{t('admin.performance.trendingTagsLimitHint')}</span>
			</div>

			<div class="form-group">
				<label for="usersPerPage" class="form-label">
					{t('admin.performance.usersPerPageLabel')}
				</label>
				<input
					type="number"
					id="usersPerPage"
					name="usersPerPage"
					class="form-input"
					min="1"
					max="50"
					bind:value={usersPerPage}
					required
				/>
				<span class="field-hint">{t('admin.performance.usersPerPageHint')}</span>
			</div>

			<div class="form-group">
				<label for="adminItemsPerPage" class="form-label">
					{t('admin.performance.adminItemsPerPageLabel')}
				</label>
				<input
					type="number"
					id="adminItemsPerPage"
					name="adminItemsPerPage"
					class="form-input"
					min="5"
					max="100"
					bind:value={adminItemsPerPage}
					required
				/>
				<span class="field-hint">{t('admin.performance.adminItemsPerPageHint')}</span>
			</div>
		</div>

		<div class="sub-section">
			<h3 class="sub-section-title">{t('admin.performance.antiDosTitle')}</h3>
			<p class="sub-section-desc">
				{t('admin.performance.antiDosDesc')}
			</p>

			<div class="form-grid">
				<div class="form-group">
					<label for="maxPostsPerRequest" class="form-label">
						{t('admin.performance.maxPostsPerRequestLabel')}
					</label>
					<input
						type="number"
						id="maxPostsPerRequest"
						name="maxPostsPerRequest"
						class="form-input"
						min="10"
						max="100"
						bind:value={maxPostsPerRequest}
						required
					/>
				</div>

				<div class="form-group">
					<label for="maxCommentsPerRequest" class="form-label">
						{t('admin.performance.maxCommentsPerRequestLabel')}
					</label>
					<input
						type="number"
						id="maxCommentsPerRequest"
						name="maxCommentsPerRequest"
						class="form-input"
						min="10"
						max="100"
						bind:value={maxCommentsPerRequest}
						required
					/>
				</div>

				<div class="form-group">
					<label for="maxCommentLength" class="form-label">
						{t('admin.performance.maxCommentLengthLabel')}
					</label>
					<input
						type="number"
						id="maxCommentLength"
						name="maxCommentLength"
						class="form-input"
						min="100"
						max="10000"
						bind:value={maxCommentLength}
						required
					/>
				</div>

				<div class="form-group">
					<label for="maxUsersSearchLimit" class="form-label">
						{t('admin.performance.maxUsersSearchLimitLabel')}
					</label>
					<input
						type="number"
						id="maxUsersSearchLimit"
						name="maxUsersSearchLimit"
						class="form-input"
						min="5"
						max="100"
						bind:value={maxUsersSearchLimit}
						required
					/>
				</div>
			</div>
		</div>

		<div class="form-actions">
			<button type="submit" class="btn-save" disabled={isSaving}>
				{isSaving ? t('admin.performance.saving') : t('admin.performance.saveButton')}
			</button>
		</div>
	</form>
</div>

<style>
	.form-grid {
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
	}
</style>
