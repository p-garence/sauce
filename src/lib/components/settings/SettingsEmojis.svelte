<!--
  @component SettingsEmojis
  @domain settings/emojis
  @description Panneau de gestion des collections d'émojis personnalisés et des favoris de l'utilisateur.
  @responsibilities
    - Piloter la gestion des 6 émojis favoris rapides (EmojiFavoritesCard)
    - Déléguer la bibliothèque, les défauts d'instance, les likes et le CRUD à AssetPackLibrary
    - Fournir l'éditeur EmojiSetEditorModal au snippet `editor` d'AssetPackLibrary
-->
<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { page } from '$app/state';
	import type {
		AssetPackLibraryResponse,
		AssetPackSummary,
		EmojiPackPayload
	} from '#lib/assets/types.ts';
	import type { EmojiItem, EmojiSet } from '#lib/types/index.ts';
	import { emojiStore } from '#lib/client/stores/emojiStore.svelte.ts';
	import AssetPackLibrary from './assets/AssetPackLibrary.svelte';
	import EmojiFavoritesCard from './emojis/EmojiFavoritesCard.svelte';
	import EmojiSetEditorModal from './emojis/EmojiSetEditorModal.svelte';
	import { t } from '#lib/i18n/index.ts';

	let library = $state<AssetPackLibraryResponse<'emoji'> | null>(null);
	let userFavoriteEmojiIds = $state<string[]>(
		Array.isArray(page.data.sessionUser?.favoriteEmojiIds)
			? [...(page.data.sessionUser.favoriteEmojiIds as string[])]
			: []
	);

	function packEmojis(pack: AssetPackSummary<'emoji'>): EmojiItem[] {
		const payload = pack.payload as EmojiPackPayload | undefined;
		return Array.isArray(payload?.emojis) ? payload.emojis : [];
	}

	function toLegacyEmojiSet(pack: AssetPackSummary | null): EmojiSet | null {
		if (!pack) return null;
		const payload = pack.payload as EmojiPackPayload | undefined;
		return {
			id: pack.id,
			ownerId: pack.ownerId,
			name: pack.name,
			description: pack.description,
			emojis: Array.isArray(payload?.emojis) ? payload.emojis : [],
			favoriteEmojiIds: [],
			isPublished: pack.isPublished,
			isDeletedByOwner: pack.isDeletedByOwner,
			isInstanceDefault: pack.isInstanceDefault,
			createdAt: new Date(pack.createdAt),
			updatedAt: new Date(pack.updatedAt)
		};
	}

	const allLibraryEmojis = $derived.by<EmojiItem[]>(() => {
		const map = new SvelteMap<string, EmojiItem>();
		if (!library) return [];
		for (const pack of [...library.instanceDefaults, ...library.owned, ...library.saved]) {
			for (const em of packEmojis(pack)) {
				if (!map.has(em.id)) map.set(em.id, em);
			}
		}
		return Array.from(map.values());
	});

	const pickerCollections = $derived.by(() => {
		if (!library) return [];
		const result: {
			id: string;
			name: string;
			isOwned: boolean;
			emojis: EmojiItem[];
		}[] = [];

		for (const p of library.instanceDefaults) {
			const ems = packEmojis(p);
			if (ems.length > 0) {
				result.push({
					id: p.id,
					name: t('settings.emojis.instanceSuffix', { name: p.name }),
					isOwned: false,
					emojis: ems
				});
			}
		}
		for (const p of library.owned) {
			const ems = packEmojis(p);
			if (ems.length > 0) {
				result.push({ id: p.id, name: p.name, isOwned: true, emojis: ems });
			}
		}
		for (const p of library.saved) {
			const ems = packEmojis(p);
			if (ems.length > 0) {
				result.push({ id: p.id, name: p.name, isOwned: false, emojis: ems });
			}
		}
		return result;
	});

	async function handleFavoriteSelected(targetId: string | null, newEmojiId: string) {
		try {
			const payload: { emojiId: string; replaceEmojiId?: string } = { emojiId: newEmojiId };
			if (targetId) payload.replaceEmojiId = targetId;

			const res = await fetch('/api/emojis/favorite', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			if (res.ok) {
				const data = await res.json();
				userFavoriteEmojiIds = data.favoriteEmojiIds || [];
				emojiStore.loadActiveEmojis();
			} else {
				const d = await res.json().catch(() => ({}));
				alert(d.error || t('settings.emojis.favoriteSelectError'));
			}
		} catch (err) {
			console.error('Erreur sélection favori:', err);
		}
	}

	async function handleFavoriteRemoved(emojiId: string) {
		try {
			const res = await fetch('/api/emojis/favorite', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ emojiId, action: 'remove' })
			});
			if (res.ok) {
				const data = await res.json();
				userFavoriteEmojiIds = data.favoriteEmojiIds || [];
				emojiStore.loadActiveEmojis();
			} else {
				const d = await res.json().catch(() => ({}));
				alert(d.error || t('settings.emojis.favoriteRemoveError'));
			}
		} catch (err) {
			console.error('Erreur suppression favori:', err);
		}
	}
</script>

<div class="settings-emojis-container">
	<EmojiFavoritesCard
		{userFavoriteEmojiIds}
		{allLibraryEmojis}
		{pickerCollections}
		onFavoriteSelected={handleFavoriteSelected}
		onFavoriteRemoved={handleFavoriteRemoved}
	/>

	<AssetPackLibrary
		kind="emoji"
		onLibraryLoaded={(lib) => (library = lib as AssetPackLibraryResponse<'emoji'>)}
		onChange={() => emojiStore.loadActiveEmojis()}
	>
		{#snippet editor({ editingPack, onSave, onCancel })}
			<EmojiSetEditorModal
				editingSet={toLegacyEmojiSet(editingPack)}
				onSave={(data) =>
					onSave({
						id: data.id,
						name: data.name,
						description: data.description,
						payload: { emojis: data.emojis }
					})}
				{onCancel}
			/>
		{/snippet}
	</AssetPackLibrary>
</div>

<style>
	.settings-emojis-container {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
</style>
