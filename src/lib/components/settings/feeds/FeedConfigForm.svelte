<!--
  @component FeedConfigForm
  @domain settings/feeds
  @description Formulaire unifié de création et d'édition d'un flux personnalisé (sources, filtres, tags, blend, RSS, algorithmes).
  @responsibilities
    - Orchestrer la création et la mise à jour d'un flux via enhance SvelteKit
    - Déléguer les sections spécialisées à FeedBlendSection, FeedRssSection, FeedTagsSection et AlgoParamsFields
    - Gérer les filtres de tri, types de contenus, carrousels et groupes exclus
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import SettingsButton from '#lib/components/settings/ui/SettingsButton.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import AlgoParamsFields from '#lib/components/settings/AlgoParamsFields.svelte';
	import FeedBlendSection from './FeedBlendSection.svelte';
	import FeedRssSection from './FeedRssSection.svelte';
	import FeedTagsSection from './FeedTagsSection.svelte';
	import type {
		UserGroup,
		UserFeed,
		FeedSource,
		FeedSortMode,
		IconId,
		RecoParamsRecord,
		StoreAlgorithmEntry
	} from '#lib/types/index.ts';
	import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';

	interface Props {
		feed?: UserFeed | null;
		feeds: UserFeed[];
		groups?: UserGroup[];
		trendingTags?: { name: string; count?: number }[];
		storeAlgorithms?: StoreAlgorithmEntry[];
		onCancel: () => void;
		onSuccess: () => void;
	}

	let {
		feed = null,
		feeds,
		groups = [],
		trendingTags = [],
		storeAlgorithms = [],
		onCancel,
		onSuccess
	}: Props = $props();

	const isEditing = $derived(!!feed?.id);
	const idPrefix = $derived(isEditing ? `edit_${feed?.id}` : 'new');
	const isFederationEnabled = $derived(
		Boolean(page.data.instanceSettings?.federationSettings?.enabled)
	);

	const SOURCE_DESCRIPTIONS: Record<FeedSource, string> = {
		public: 'Toutes les publications visibles sur votre instance (et vos abonnements distants).',
		friends_network: 'Publications de votre instance et des instances amies de la fédération.',
		following: 'Uniquement les publications des comptes que vous suivez (locaux et distants).',
		groups: 'Uniquement les publications des membres des groupes sélectionnés.',
		blend: 'Mélange deux de vos flux existants selon le dosage de votre choix.',
		rss: 'Agrège des flux RSS ou Atom externes dans votre fil.',
		recommended: 'Flux personnalisé piloté par un algorithme de recommandation du Store.'
	};

	const AVAILABLE_CONTENT_TYPES = [
		{ id: 'text', label: 'Texte' },
		{ id: 'image', label: 'Image' },
		{ id: 'video', label: 'Vidéo' },
		{ id: 'carousel', label: 'Carrousel' }
	];

	const CAROUSEL_CHILD_TYPES = [
		{ id: 'image', label: 'Image' },
		{ id: 'video', label: 'Vidéo' },
		{ id: 'text', label: 'Texte' }
	];

	let feedActionLoading = $state(false);
	let currentSource = $state<FeedSource>(untrack(() => feed?.source || 'public'));
	let currentSortMode = $state<FeedSortMode>(untrack(() => feed?.sortMode || 'chrono'));
	let currentTags = $state<string[]>(
		untrack(() => (feed?.includeTags ? [...feed.includeTags] : []))
	);
	let currentTagFilterMode = $state<'all' | 'include' | 'exclude'>(
		untrack(
			() =>
				feed?.tagFilterMode ||
				(feed?.includeTags && feed.includeTags.length > 0 ? 'include' : 'all')
		)
	);
	let currentExcludedGroups = $state<string[]>(
		untrack(() => (feed?.excludedGroupIds ? [...feed.excludedGroupIds] : []))
	);
	let currentContentTypeFilterMode = $state<'all' | 'include' | 'exclude'>(
		untrack(() => feed?.contentTypeFilterMode || 'all')
	);
	let currentContentTypes = $state<string[]>(
		untrack(() => (feed?.contentTypes ? [...feed.contentTypes] : []))
	);
	let currentCarouselContentTypeFilterMode = $state<'all' | 'include' | 'exclude'>(
		untrack(() => feed?.carouselContentTypeFilterMode || 'all')
	);
	let currentCarouselContentTypes = $state<string[]>(
		untrack(() => (feed?.carouselContentTypes ? [...feed.carouselContentTypes] : []))
	);

	// Blend
	const availableCandidateFeeds = $derived(
		feeds.filter((f) => f.source !== 'blend' && (!feed?.id || f.id !== feed.id))
	);
	let currentBlendFeedA = $state<string>(
		untrack(() => feed?.blendFeedAId || availableCandidateFeeds[0]?.id || '')
	);
	let currentBlendFeedB = $state<string>(
		untrack(() => feed?.blendFeedBId || availableCandidateFeeds[1]?.id || '')
	);
	let currentBlendRatio = $state<number>(untrack(() => feed?.blendRatio ?? 50));

	// RSS
	let currentRssUrls = $state<string[]>(untrack(() => (feed?.rssUrls ? [...feed.rssUrls] : [])));

	// Recommandation algorithmique
	let currentRecoKey = $state<string>(
		untrack(() => {
			if (feed?.recoServerId && feed?.recoAlgoId) {
				return `${feed.recoServerId}:${feed.recoAlgoId}`;
			}
			if (feed?.recoAlgoId) {
				const found = storeAlgorithms.find((e) => e.manifest.id === feed.recoAlgoId);
				if (found) return `${found.serverId}:${found.manifest.id}`;
			}
			return storeAlgorithms[0]
				? `${storeAlgorithms[0].serverId}:${storeAlgorithms[0].manifest.id}`
				: '';
		})
	);

	const selectedStoreEntry = $derived(
		storeAlgorithms.find((e) => `${e.serverId}:${e.manifest.id}` === currentRecoKey) ??
			storeAlgorithms[0] ??
			null
	);

	let currentRecoParams = $state<RecoParamsRecord>(
		untrack(() => {
			if (feed?.recoParams && typeof feed.recoParams === 'object') {
				return { ...feed.recoParams };
			}
			const first = storeAlgorithms[0];
			if (!first) return {};
			const defaults: RecoParamsRecord = {};
			for (const field of first.manifest.paramsSchema) {
				defaults[field.key] = field.default;
			}
			return defaults;
		})
	);

	function handleSelectStoreAlgo(nextKey: string) {
		currentRecoKey = nextKey;
		const entry = storeAlgorithms.find((e) => `${e.serverId}:${e.manifest.id}` === nextKey);
		if (entry) {
			const defaults: RecoParamsRecord = {};
			for (const field of entry.manifest.paramsSchema) {
				defaults[field.key] = field.default;
			}
			currentRecoParams = defaults;
		}
	}
</script>

<form
	method="POST"
	action={isEditing ? '?/updateFeed' : '?/createFeed'}
	class="feed-form"
	{@attach enhance(() => {
		feedActionLoading = true;
		clearMainFeedState();
		return async ({ update }) => {
			await update();
			feedActionLoading = false;
			onSuccess();
		};
	})}
>
	{#if isEditing && feed}
		<input type="hidden" name="feedId" value={feed.id} />
	{/if}
	<input type="hidden" name="includeTags" value={JSON.stringify(currentTags)} />

	<div class="input-group">
		<label for={`${idPrefix}_feed_name`}>Nom du flux</label>
		<input
			id={`${idPrefix}_feed_name`}
			type="text"
			name="name"
			value={feed?.name || ''}
			placeholder={isEditing ? undefined : 'Mes abonnements'}
			required
			maxlength="50"
		/>
	</div>

	<div class="input-group">
		<label for={`${idPrefix}_feed_source`}>Source des posts</label>
		<select id={`${idPrefix}_feed_source`} name="source" bind:value={currentSource}>
			<optgroup label="Sources sociales">
				<option value="public">Mon instance</option>
				{#if isFederationEnabled || currentSource === 'friends_network'}
					<option value="friends_network">Fédération</option>
				{/if}
				<option value="following">Mes abonnements</option>
				<option value="groups">Groupe(s) d'utilisateurice(s)</option>
			</optgroup>
			<optgroup label="Flux spéciaux">
				{#if storeAlgorithms.length > 0 || currentSource === 'recommended'}
					<option value="recommended">Algorithme de recommandation</option>
				{/if}
				<option value="blend">Fusion de flux</option>
				<option value="rss">Flux RSS externes</option>
			</optgroup>
		</select>
		<span class="input-hint">{SOURCE_DESCRIPTIONS[currentSource]}</span>
	</div>

	{#if currentSource === 'groups'}
		<div class="groups-checkbox-section">
			<span class="section-subtitle">Sélectionnez les groupes sources :</span>
			{#if groups.length === 0}
				<div class="empty-hint">
					Vous n'avez pas encore créé de groupe. Vous pouvez en créer dans l'onglet « Mes groupes ».
				</div>
			{:else}
				<div class="groups-grid">
					{#each groups as group (group.id)}
						<label class="group-checkbox-item">
							<input
								type="checkbox"
								name="groupIds"
								value={group.id}
								checked={feed?.groupIds?.includes(group.id)}
							/>
							{#if group.icon && group.icon !== 'star'}
								<span class="group-icon-custom">
									<Icon name={group.icon as IconId} size={16} />
								</span>
							{/if}
							<span class="group-name">{group.name}</span>
						</label>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	{#if currentSource === 'blend'}
		<FeedBlendSection
			{idPrefix}
			allFeeds={feeds}
			candidateFeeds={availableCandidateFeeds}
			blendFeedAId={currentBlendFeedA}
			blendFeedBId={currentBlendFeedB}
			blendRatio={currentBlendRatio}
			onChangeFeedA={(id) => (currentBlendFeedA = id)}
			onChangeFeedB={(id) => (currentBlendFeedB = id)}
			onChangeRatio={(r) => (currentBlendRatio = r)}
		/>
	{/if}

	{#if currentSource === 'rss'}
		<FeedRssSection
			{idPrefix}
			rssUrls={currentRssUrls}
			onChange={(next) => (currentRssUrls = next)}
		/>
	{/if}

	{#if currentSource === 'recommended'}
		<div class="algo-config-section">
			{#if storeAlgorithms.length > 0}
				<div class="input-group">
					<label for={`${idPrefix}_reco_algo`}>Algorithme choisi</label>
					<select
						id={`${idPrefix}_reco_algo`}
						value={currentRecoKey}
						onchange={(e: Event) =>
							handleSelectStoreAlgo((e.currentTarget as HTMLSelectElement).value)}
					>
						{#each storeAlgorithms as entry (`${entry.serverId}:${entry.manifest.id}`)}
							<option value={`${entry.serverId}:${entry.manifest.id}`}>
								{entry.manifest.name} ({entry.serverName})
							</option>
						{/each}
					</select>
					{#if selectedStoreEntry}
						<span class="input-hint">{selectedStoreEntry.manifest.description}</span>
					{/if}
				</div>

				{#if selectedStoreEntry}
					<input type="hidden" name="recoServerId" value={selectedStoreEntry.serverId} />
					<input type="hidden" name="recoAlgoId" value={selectedStoreEntry.manifest.id} />
					<input type="hidden" name="recoParams" value={JSON.stringify(currentRecoParams)} />

					<AlgoParamsFields
						paramsSchema={selectedStoreEntry.manifest.paramsSchema}
						values={currentRecoParams}
						idPrefix={`${idPrefix}_reco`}
						onChange={(next) => (currentRecoParams = next)}
					/>
				{/if}
			{:else}
				<input type="hidden" name="recoServerId" value={feed?.recoServerId || ''} />
				<input type="hidden" name="recoAlgoId" value={feed?.recoAlgoId || ''} />
				<input type="hidden" name="recoParams" value={JSON.stringify(currentRecoParams)} />
				<span class="input-hint">
					Ce flux utilise l'algorithme <code>{feed?.recoAlgoId || 'inconnu'}</code> (aucun serveur d'algorithme
					n'est actuellement actif sur l'instance, le mode de repli local sera utilisé).
				</span>
			{/if}
		</div>
	{/if}

	{#if currentSource !== 'blend' && currentSource !== 'rss' && currentSource !== 'recommended'}
		<FeedTagsSection
			{idPrefix}
			tagFilterMode={currentTagFilterMode}
			tags={currentTags}
			{trendingTags}
			onChangeMode={(m) => (currentTagFilterMode = m)}
			onChangeTags={(t) => (currentTags = t)}
		/>

		<div class="input-group">
			<label for={`${idPrefix}_sort_mode`}>Tri des posts</label>
			<select id={`${idPrefix}_sort_mode`} name="sortMode" bind:value={currentSortMode}>
				<option value="chrono">Chronologique (Plus récents)</option>
				<option value="oldest">Chronologique inversé (Plus anciens)</option>
				<option value="trending">Tendance (Score d'engagement)</option>
				<option value="discussed">Les plus discutés (Commentaires)</option>
				<option value="random">Aléatoire (Découverte)</option>
			</select>
		</div>

		{#if currentSortMode !== 'chrono'}
			<div class="input-group">
				<label for={`${idPrefix}_time_window`}>Période considérée</label>
				<select id={`${idPrefix}_time_window`} name="timeWindow" value={feed?.timeWindow || '7d'}>
					<option value="24h">Dernières 24 heures</option>
					<option value="7d">7 derniers jours</option>
					<option value="30d">30 derniers jours</option>
					<option value="all">Tout les temps</option>
				</select>
			</div>
		{/if}

		<div class="input-group">
			<label for={`${idPrefix}_content_type_mode`}>Filtre par type de contenu</label>
			<select
				id={`${idPrefix}_content_type_mode`}
				name="contentTypeFilterMode"
				bind:value={currentContentTypeFilterMode}
			>
				<option value="all">Tous les types de contenus</option>
				<option value="include">Afficher uniquement les types sélectionnés</option>
				<option value="exclude">Exclure les types sélectionnés</option>
			</select>
		</div>

		{#if currentContentTypeFilterMode !== 'all'}
			<div class="groups-checkbox-section">
				<span class="section-subtitle">
					Types de posts {currentContentTypeFilterMode === 'include' ? 'à inclure' : 'à exclure'} :
				</span>
				<div class="groups-grid">
					{#each AVAILABLE_CONTENT_TYPES as ctype (ctype.id)}
						<div class="content-type-item-block">
							<label class="group-checkbox-item">
								<input
									type="checkbox"
									name="contentTypes"
									value={ctype.id}
									checked={currentContentTypes.includes(ctype.id)}
									onchange={(e: Event) => {
										const checked = (e.target as HTMLInputElement).checked;
										currentContentTypes = checked
											? [...currentContentTypes, ctype.id]
											: currentContentTypes.filter((t) => t !== ctype.id);
									}}
								/>
								<span class="group-name">{ctype.label}</span>
							</label>

							{#if ctype.id === 'carousel' && ((currentContentTypeFilterMode === 'include' && currentContentTypes.includes('carousel')) || currentContentTypeFilterMode === 'exclude')}
								<div class="carousel-subfilter-section">
									<label for={`${idPrefix}_carousel_sub`}>
										Sous-filtrer les carrousels par contenu interne :
									</label>
									<select
										id={`${idPrefix}_carousel_sub`}
										name="carouselContentTypeFilterMode"
										bind:value={currentCarouselContentTypeFilterMode}
									>
										<option value="all">Tous les carrousels</option>
										<option value="include">Carrousels contenant au moins un...</option>
										<option value="exclude">Carrousels ne contenant aucun...</option>
									</select>

									{#if currentCarouselContentTypeFilterMode !== 'all'}
										<div class="groups-grid" style="margin-top: 6px;">
											{#each CAROUSEL_CHILD_TYPES as childType (childType.id)}
												<label class="group-checkbox-item">
													<input
														type="checkbox"
														name="carouselContentTypes"
														value={childType.id}
														checked={currentCarouselContentTypes.includes(childType.id)}
														onchange={(e: Event) => {
															const checked = (e.target as HTMLInputElement).checked;
															currentCarouselContentTypes = checked
																? [...currentCarouselContentTypes, childType.id]
																: currentCarouselContentTypes.filter((t) => t !== childType.id);
														}}
													/>
													<span class="group-name">{childType.label}</span>
												</label>
											{/each}
										</div>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/if}

		{#if groups.length > 0}
			<div class="groups-checkbox-section">
				<span class="section-subtitle">Exclure des groupes :</span>
				<span class="input-hint" style="margin-bottom: 8px;">
					Ne pas afficher les publications des membres de ces groupes.
				</span>
				<div class="groups-grid">
					{#each groups as group (group.id)}
						<label class="group-checkbox-item">
							<input
								type="checkbox"
								name="excludedGroupIds"
								value={group.id}
								checked={currentExcludedGroups.includes(group.id)}
								onchange={(e: Event) => {
									const checked = (e.target as HTMLInputElement).checked;
									currentExcludedGroups = checked
										? [...currentExcludedGroups, group.id]
										: currentExcludedGroups.filter((g) => g !== group.id);
								}}
							/>
							{#if group.icon && group.icon !== 'star'}
								<span class="group-icon-custom">
									<Icon name={group.icon as IconId} size={16} />
								</span>
							{/if}
							<span class="group-name">{group.name}</span>
						</label>
					{/each}
				</div>
			</div>
		{/if}
	{/if}

	{#if currentSource !== 'rss'}
		<div class="checkbox-group">
			<input
				type="checkbox"
				id={`${idPrefix}_hideSeen`}
				name="hideSeen"
				value="true"
				checked={feed?.hideSeen}
			/>
			<label for={`${idPrefix}_hideSeen`}>Masquer les posts déjà vus</label>
		</div>
	{/if}

	<div class="checkbox-group">
		<input
			type="checkbox"
			id={`${idPrefix}_showStories`}
			name="showStories"
			value="true"
			checked={feed ? feed.showStories !== false : currentSource !== 'rss'}
		/>
		<label for={`${idPrefix}_showStories`}>Afficher les stories sur ce flux</label>
	</div>

	<div class="form-actions">
		<SettingsButton type="submit" disabled={feedActionLoading}>
			{isEditing ? 'Enregistrer' : 'Créer'}
		</SettingsButton>
		<SettingsButton variant="secondary" onclick={onCancel}>Annuler</SettingsButton>
	</div>
</form>

<style>
	.feed-form {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.input-group label {
		display: block;
		margin-bottom: 6px;
		font-weight: bold;
		font-size: 0.9rem;
		color: var(--text-primary);
	}
	.input-group input[type='text'],
	.input-group select {
		width: 100%;
		padding: 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 1rem;
		background: var(--bg-surface);
	}
	.input-hint {
		font-size: 0.8rem;
		color: var(--text-muted);
		margin-top: 4px;
		display: block;
	}
	.algo-config-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
		background: var(--accent-soft);
		border: 1px solid var(--accent-border);
		border-radius: 10px;
		padding: 12px;
	}
	.content-type-item-block {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.carousel-subfilter-section {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-left: 3px solid var(--primary);
		border-radius: var(--radius-md);
		padding: 10px 14px;
		margin-left: 24px;
		margin-top: 4px;
		margin-bottom: 6px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.carousel-subfilter-section label {
		font-weight: 600;
		font-size: 0.85rem;
		color: var(--text-secondary);
		display: block;
		margin-bottom: 2px;
	}
	.carousel-subfilter-section select {
		width: 100%;
		padding: 9px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.95rem;
		background: var(--bg-surface);
		color: var(--text-heading);
		outline: none;
		cursor: pointer;
	}
	.groups-checkbox-section {
		background: var(--bg-page);
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 12px;
	}
	.section-subtitle {
		font-weight: 600;
		font-size: 0.85rem;
		color: var(--text-secondary);
		display: block;
		margin-bottom: 8px;
	}
	.groups-grid {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.group-checkbox-item {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.9rem;
		color: var(--text-heading);
		cursor: pointer;
	}
	.group-icon-custom {
		display: flex;
		align-items: center;
		color: var(--text-muted);
	}
	.empty-hint {
		font-size: 0.85rem;
		color: var(--text-faint);
		font-style: italic;
	}
	.checkbox-group {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.95rem;
	}
	.form-actions {
		display: flex;
		gap: 12px;
		margin-top: 8px;
	}
	.form-actions :global(> *) {
		flex: 1;
	}
</style>
