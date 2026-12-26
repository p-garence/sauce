/**
 * @module client/iconTheme
 * @description Store Svelte 5 du pack d'icônes actif (Lucide par défaut ou pack personnalisé).
 */

import { browser } from '$app/env';
import type { AssetPackSummary } from '#lib/assets/types.ts';
import type { IconId, IconPack } from '#lib/icons/types.ts';
import { normalizeCustomIconsMap } from '#lib/icons/catalog.ts';

class IconThemeState {
	pack = $state<IconPack>('lucide');
	fallback = $state<'lucide' | 'original'>('lucide');
	customIcons = $state<Record<string, string>>({});
	activeIconSetId = $state<string | null>(null);
	activeIconSetName = $state<string | null>(null);

	constructor() {
		if (browser) {
			this.activeIconSetId = localStorage.getItem('active_icon_set_id');
			this.activeIconSetName = localStorage.getItem('active_icon_set_name');

			const saved = localStorage.getItem('icon_pack');
			if (saved === 'original' || saved === 'lucide' || saved === 'sauce') {
				this.pack = saved as IconPack;
			} else if (saved === 'custom') {
				this.pack = 'sauce';
			} else {
				this.pack = 'lucide';
			}

			const savedFallback = localStorage.getItem('icon_fallback');
			if (savedFallback === 'original' || savedFallback === 'lucide') {
				this.fallback = savedFallback;
			} else {
				this.fallback = 'lucide';
			}

			try {
				const savedCustom =
					localStorage.getItem('custom_icons_data') || localStorage.getItem('custom_icons_draft');
				if (savedCustom) {
					this.customIcons = normalizeCustomIconsMap(JSON.parse(savedCustom));
				}
			} catch (e) {
				console.error('Error loading custom icons', e);
			}
		}
	}

	setPack(newPack: IconPack) {
		this.pack = newPack;
		if (browser) {
			localStorage.setItem('icon_pack', newPack);
		}
	}

	setFallback(newFallback: 'lucide' | 'original') {
		this.fallback = newFallback;
		if (browser) {
			localStorage.setItem('icon_fallback', newFallback);
		}
	}

	setCustomIcon(id: IconId, dataUrl: string) {
		this.customIcons = { ...this.customIcons, [id]: dataUrl };
		if (browser) {
			try {
				const serialized = JSON.stringify(this.customIcons);
				localStorage.setItem('custom_icons_data', serialized);
				localStorage.setItem('custom_icons_draft', serialized);
			} catch (e) {
				console.error('Error saving custom icon to localStorage', e);
				alert('Stockage local saturé ou erreur lors de l’enregistrement de l’icône.');
			}
		}
	}

	removeCustomIcon(id: IconId) {
		const next = { ...this.customIcons };
		delete next[id];
		this.customIcons = next;
		if (browser) {
			const serialized = JSON.stringify(this.customIcons);
			localStorage.setItem('custom_icons_data', serialized);
			localStorage.setItem('custom_icons_draft', serialized);
		}
	}

	clearAllCustomIcons() {
		this.customIcons = {};
		if (browser) {
			localStorage.removeItem('custom_icons_data');
			localStorage.removeItem('custom_icons_draft');
		}
	}

	getCustomIcon(id: IconId): string | null {
		return this.customIcons[id] || null;
	}

	applyServerIconSet(
		set: { id: string; name: string; icons: Record<string, string>; fallback?: string } | null
	) {
		if (set) {
			this.activeIconSetId = set.id;
			this.activeIconSetName = set.name;
			this.customIcons = normalizeCustomIconsMap(set.icons);
			this.fallback = (set.fallback as 'lucide' | 'original') || 'lucide';
			this.setPack('sauce');
			if (browser) {
				localStorage.setItem('active_icon_set_id', set.id);
				localStorage.setItem('active_icon_set_name', set.name);
				localStorage.setItem('custom_icons_data', JSON.stringify(this.customIcons));
			}
		} else {
			this.revertToDefault();
		}
	}

	applyAssetPack(pack: AssetPackSummary<'icon'> | null) {
		if (!pack) {
			this.revertToDefault();
			return;
		}
		this.applyServerIconSet({
			id: pack.id,
			name: pack.name,
			icons: pack.payload?.icons || {},
			fallback: pack.payload?.fallback || 'lucide'
		});
	}

	async loadActiveFromServer() {
		if (!browser) return;
		try {
			const res = await fetch('/api/asset-packs/icon/active');
			if (!res.ok) return;
			const data = (await res.json()) as { packs?: AssetPackSummary<'icon'>[] };
			if (Array.isArray(data.packs) && data.packs.length > 0) {
				this.applyAssetPack(data.packs[0]);
			}
		} catch (err) {
			console.error('Erreur chargement pack d’icônes actif:', err);
		}
	}

	revertToDefault() {
		this.activeIconSetId = null;
		this.activeIconSetName = null;
		this.setPack('lucide');
		if (browser) {
			localStorage.removeItem('active_icon_set_id');
			localStorage.removeItem('active_icon_set_name');
		}
	}
}

export const iconTheme = new IconThemeState();
