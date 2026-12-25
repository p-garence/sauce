<!--
  @component SettingsAlgorithms
  @domain settings/algorithms
  @description Onglet utilisateur de gestion du consentement algorithmique (`none`, `partial`, `total`) et Store d'installation de flux recommandés personnalisés.
  @responsibilities
    - Expliquer clairement et modifier le niveau de consentement aux recommandations (avec purge automatique si sortie du mode total)
    - Présenter le Store des algorithmes activés sur l'instance avec leurs curseurs/options configurables
    - Permettre d'ajouter un algorithme en un clic dans la liste des flux personnels de l'utilisateur
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import SettingsCard from '#lib/components/settings/ui/SettingsCard.svelte';
	import SettingsButton from '#lib/components/settings/ui/SettingsButton.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import AlgoParamsFields from './AlgoParamsFields.svelte';
	import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';
	import type {
		ConsentLevel,
		RecoAlgorithmManifest,
		RecoParamsRecord,
		StoreAlgorithmEntry,
		UserFeed
	} from '#lib/types/index.ts';

	interface Props {
		consentLevel: ConsentLevel;
		storeAlgorithms: StoreAlgorithmEntry[];
		feeds: UserFeed[];
		form?: {
			algoSuccess?: boolean;
			algoMessage?: string;
			consentSuccess?: boolean;
			consentMessage?: string;
		} | null;
	}

	let { consentLevel, storeAlgorithms, feeds, form = null }: Props = $props();

	let selectedConsent = $derived<ConsentLevel>(consentLevel || 'none');
	let savingConsent = $state(false);
	let installingKey = $state<string | null>(null);

	function buildDefaultParams(manifest: RecoAlgorithmManifest): RecoParamsRecord {
		const defaults: RecoParamsRecord = {};
		for (const field of manifest.paramsSchema) {
			defaults[field.key] = field.default;
		}
		return defaults;
	}

	function entryKey(entry: StoreAlgorithmEntry): string {
		return `${entry.serverId}:${entry.manifest.id}`;
	}

	let draftParamsByKey = $state<Record<string, RecoParamsRecord>>(
		untrack(() => {
			const init: Record<string, RecoParamsRecord> = {};
			for (const entry of storeAlgorithms) {
				init[entryKey(entry)] = buildDefaultParams(entry.manifest);
			}
			return init;
		})
	);

	let draftNamesByKey = $state<Record<string, string>>(
		untrack(() => {
			const init: Record<string, string> = {};
			for (const entry of storeAlgorithms) {
				init[entryKey(entry)] = entry.manifest.name;
			}
			return init;
		})
	);

	let activateNowByKey = $state<Record<string, boolean>>({});

	function getParamsForEntry(entry: StoreAlgorithmEntry): RecoParamsRecord {
		return draftParamsByKey[entryKey(entry)] ?? buildDefaultParams(entry.manifest);
	}

	function setParamsForEntry(entry: StoreAlgorithmEntry, next: RecoParamsRecord) {
		draftParamsByKey = {
			...draftParamsByKey,
			[entryKey(entry)]: next
		};
	}

	function countInstalledFeeds(entry: StoreAlgorithmEntry): number {
		return feeds.filter(
			(f) =>
				f.source === 'recommended' &&
				f.recoAlgoId === entry.manifest.id &&
				(!f.recoServerId || f.recoServerId === entry.serverId)
		).length;
	}

	const CONSENT_OPTIONS: Array<{
		value: ConsentLevel;
		title: string;
		badge: string;
		description: string;
	}> = [
		{
			value: 'none',
			title: 'Aucune personnalisation',
			badge: '100 % neutre',
			description:
				"Aucune de vos interactions n'est utilisée. Vos bulles de stories restent purement chronologiques et les flux d'algorithmes affichent uniquement les tendances générales."
		},
		{
			value: 'partial',
			title: 'Affinité locale & éphémère',
			badge: 'Zéro stockage externe',
			description:
				"Rien n'est enregistré sur le serveur d'algorithmes : vos likes trient localement vos bulles de stories non-vues et vos goûts publics sont projetés à la volée en mémoire le temps d'une requête."
		},
		{
			value: 'total',
			title: 'Contribution collaborative anonymisée',
			badge: 'Graphe HMAC',
			description:
				'Vos interactions publiques explicites (likes, commentaires, abonnements publics, masquages) enrichissent le graphe collaboratif sous pseudonyme cryptographique. Aucun temps de lecture ni vitesse de scroll ne sont mesurés. Revenir à un autre niveau purge immédiatement vos signaux.'
		}
	];
</script>

<SettingsCard
	title="Confidentialité & Consentement algorithmique"
	description="Choisissez comment vos interactions explicites peuvent être utilisées pour personnaliser vos stories et vos flux recommandés. Aucun traçage passif (temps de visionnage, vitesse de défilement) n'existe dans l'application."
>
	{#if form?.consentMessage}
		<div class="feedback-wrap">
			<Alert variant={form.consentSuccess ? 'success' : 'error'}>
				{form.consentMessage}
			</Alert>
		</div>
	{/if}

	<form
		method="POST"
		action="?/updateConsentLevel"
		class="consent-form"
		{@attach enhance(() => {
			savingConsent = true;
			clearMainFeedState();
			return async ({ update }) => {
				await update({ reset: false });
				savingConsent = false;
			};
		})}
	>
		<div class="consent-cards">
			{#each CONSENT_OPTIONS as opt (opt.value)}
				<label class={['consent-card', { selected: selectedConsent === opt.value }]}>
					<div class="consent-top">
						<div class="consent-radio-title">
							<input
								type="radio"
								name="consentLevel"
								value={opt.value}
								checked={selectedConsent === opt.value}
								onchange={() => (selectedConsent = opt.value)}
							/>
							<span class="consent-title">{opt.title}</span>
						</div>
						<span class="consent-badge">{opt.badge}</span>
					</div>
					<p class="consent-desc">{opt.description}</p>
				</label>
			{/each}
		</div>

		<div class="consent-actions">
			<SettingsButton type="submit" disabled={savingConsent || selectedConsent === consentLevel}>
				{savingConsent ? 'Enregistrement...' : 'Enregistrer mon choix'}
			</SettingsButton>
		</div>
	</form>
</SettingsCard>

<SettingsCard
	title="Store d'algorithmes"
	description="Ajustez les curseurs d'un algorithme selon votre humeur et ajoutez-le à votre sélecteur de flux en haut de l'écran. Vous pouvez installer plusieurs variantes d'un même algorithme."
>
	{#if form?.algoMessage}
		<div class="feedback-wrap">
			<Alert variant={form.algoSuccess ? 'success' : 'error'}>
				{form.algoMessage}
			</Alert>
		</div>
	{/if}

	{#if consentLevel === 'none'}
		<div class="feedback-wrap">
			<Alert variant="info" compact>
				Votre consentement est actuellement réglé sur « Aucune personnalisation » : les flux
				installés ci-dessous fonctionneront en mode découverte générale (tendances et vélocité) sans
				bulle personnelle tant que vous n'activez pas l'affinité locale ou collaborative ci-dessus.
			</Alert>
		</div>
	{/if}

	<div class="store-list">
		{#each storeAlgorithms as entry (entryKey(entry))}
			{const key = $derived(entryKey(entry))}
			{const installedCount = $derived(countInstalledFeeds(entry))}
			<div class="store-card">
				<div class="store-card-header">
					<div class="store-title-block">
						<div class="store-title-row">
							<h3>{entry.manifest.name}</h3>
							<span class="version-pill">v{entry.manifest.version}</span>
							{#if installedCount > 0}
								<span class="installed-pill">
									Installé ({installedCount})
								</span>
							{/if}
						</div>
						<span class="server-origin">
							Fourni par {entry.serverName} — {entry.manifest.author}
						</span>
					</div>
				</div>

				<p class="store-desc">{entry.manifest.description}</p>

				<form
					method="POST"
					action="?/installAlgoFeed"
					class="install-form"
					{@attach enhance(() => {
						installingKey = key;
						clearMainFeedState();
						return async ({ update }) => {
							await update({ reset: false });
							installingKey = null;
						};
					})}
				>
					<input type="hidden" name="recoServerId" value={entry.serverId} />
					<input type="hidden" name="recoAlgoId" value={entry.manifest.id} />
					<input type="hidden" name="recoParams" value={JSON.stringify(getParamsForEntry(entry))} />

					<AlgoParamsFields
						paramsSchema={entry.manifest.paramsSchema}
						values={getParamsForEntry(entry)}
						idPrefix={`store_${entry.serverId}_${entry.manifest.id}`}
						onChange={(next) => setParamsForEntry(entry, next)}
					/>

					<div class="install-footer">
						<div class="feed-name-field">
							<label for={`feed_title_${key}`}>Nom du flux dans votre menu</label>
							<input
								id={`feed_title_${key}`}
								type="text"
								name="name"
								maxlength="50"
								required
								value={draftNamesByKey[key] ?? entry.manifest.name}
								oninput={(e: Event) => {
									draftNamesByKey = {
										...draftNamesByKey,
										[key]: (e.currentTarget as HTMLInputElement).value
									};
								}}
							/>
						</div>

						<label class="activate-now-row">
							<input
								type="checkbox"
								name="activateNow"
								value="true"
								checked={activateNowByKey[key] ?? true}
								onchange={(e: Event) => {
									activateNowByKey = {
										...activateNowByKey,
										[key]: (e.currentTarget as HTMLInputElement).checked
									};
								}}
							/>
							<span>Définir comme flux actif immédiatement</span>
						</label>

						<div class="install-btn-row">
							<SettingsButton type="submit" disabled={installingKey === key}>
								{installingKey === key ? 'Ajout en cours...' : 'Ajouter à mes flux'}
							</SettingsButton>
						</div>
					</div>
				</form>
			</div>
		{/each}
	</div>
</SettingsCard>

<style>
	.feedback-wrap {
		margin-bottom: 16px;
	}

	.consent-form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.consent-cards {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.consent-card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 14px 16px;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-lg);
		background: var(--bg-page);
		cursor: pointer;
		transition:
			border-color 0.15s ease,
			background-color 0.15s ease;
	}

	.consent-card.selected {
		border-color: var(--accent);
		background: var(--bg-surface);
		box-shadow: var(--shadow-md);
	}

	.consent-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}

	.consent-radio-title {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.consent-title {
		font-weight: 700;
		font-size: 0.96rem;
		color: var(--text-primary);
	}

	.consent-badge {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 3px 9px;
		border-radius: var(--radius-full);
		background: var(--bg-subtle);
		color: var(--text-secondary);
	}

	.consent-card.selected .consent-badge {
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.consent-desc {
		margin: 0;
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.consent-actions {
		display: flex;
		justify-content: flex-end;
	}

	.store-list {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.store-card {
		border: 1px solid var(--border-default);
		border-radius: 14px;
		padding: 18px;
		background: var(--bg-surface);
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.store-card-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 12px;
	}

	.store-title-block {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.store-title-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.store-title-row h3 {
		margin: 0;
		font-size: 1.1rem;
		color: var(--text-primary);
	}

	.version-pill {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-full);
		background: var(--bg-subtle);
		color: var(--text-muted);
	}

	.installed-pill {
		font-size: 0.75rem;
		font-weight: 700;
		padding: 2px 8px;
		border-radius: var(--radius-full);
		background: var(--success-soft);
		color: var(--success-text);
	}

	.server-origin {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.store-desc {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.install-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.install-footer {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding-top: 10px;
		border-top: 1px solid var(--border-subtle);
	}

	.feed-name-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.feed-name-field label {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.feed-name-field input {
		padding: 9px 12px;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: 0.92rem;
		background: var(--bg-page);
		color: var(--text-primary);
	}

	.activate-now-row {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.88rem;
		color: var(--text-secondary);
		cursor: pointer;
	}

	.install-btn-row {
		display: flex;
		justify-content: flex-end;
	}
</style>
