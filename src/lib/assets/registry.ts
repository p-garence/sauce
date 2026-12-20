/**
 * @module assets/registry
 * @description Registre déclaratif des types d'Asset Packs (validation, extraction médias, aperçus, réécriture proxy fédéré).
 */

import {
	ASSET_PACK_KINDS,
	type AssetPackKind,
	type AssetPackPayloadMap,
	type EmojiPackItem,
	type FilterPackItem,
	type FontPackItem
} from './types';

export interface AssetPackKindConfig<K extends AssetPackKind = AssetPackKind> {
	kind: K;
	label: string;
	itemLabel: string;
	activationMode: 'single' | 'multi';
	maxItems: number;
	validatePayload: (raw: unknown) => AssetPackPayloadMap[K];
	countItems: (payload: AssetPackPayloadMap[K]) => number;
	extractMediaUrls: (payload: AssetPackPayloadMap[K]) => string[];
	extractPreviews: (payload: AssetPackPayloadMap[K], limit?: number) => string[];
	rewriteMediaUrls: (
		payload: AssetPackPayloadMap[K],
		mapUrl: (url: string) => string
	) => AssetPackPayloadMap[K];
}

const SAFE_URL_RE = /^(\/media\/|\/api\/federation\/media\?|https?:\/\/)/i;
const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_FONT_FAMILY_RE = /^[a-zA-Z0-9 _-]{1,40}$/;

function isSafeMediaUrl(url: unknown): url is string {
	return typeof url === 'string' && url.trim().length > 0 && SAFE_URL_RE.test(url.trim());
}

function isSafeIconUrl(url: unknown): url is string {
	return (
		typeof url === 'string' &&
		url.trim().length > 0 &&
		(SAFE_URL_RE.test(url.trim()) || SAFE_RASTER_DATA_URL_RE.test(url.trim()))
	);
}

function clampNumber(raw: unknown, min: number, max: number): number | undefined {
	if (raw === undefined || raw === null || raw === '') return undefined;
	const n = Number(raw);
	if (!Number.isFinite(n)) return undefined;
	return Math.max(min, Math.min(max, n));
}

function sanitizeId(raw: unknown, fallbackIndex: number): string {
	if (typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw.trim())) {
		return raw.trim();
	}
	return `item_${fallbackIndex}`;
}

export function isAssetPackKind(value: unknown): value is AssetPackKind {
	return typeof value === 'string' && (ASSET_PACK_KINDS as readonly string[]).includes(value);
}

const iconConfig: AssetPackKindConfig<'icon'> = {
	kind: 'icon',
	label: 'Icônes',
	itemLabel: 'icône',
	activationMode: 'single',
	maxItems: 120,
	validatePayload(raw) {
		const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
		const rawIcons =
			obj.icons && typeof obj.icons === 'object' ? (obj.icons as Record<string, unknown>) : {};
		const icons: Record<string, string> = {};
		let count = 0;
		for (const [key, val] of Object.entries(rawIcons)) {
			if (count >= this.maxItems) break;
			if (/^[a-zA-Z0-9._-]{1,64}$/.test(key) && isSafeIconUrl(val)) {
				icons[key] = val.trim();
				count++;
			}
		}
		const fallback = obj.fallback === 'original' ? 'original' : 'lucide';
		return { icons, fallback };
	},
	countItems(payload) {
		return Object.keys(payload.icons || {}).length;
	},
	extractMediaUrls(payload) {
		return Object.values(payload.icons || {}).filter(isSafeMediaUrl);
	},
	extractPreviews(payload, limit = 6) {
		return Object.values(payload.icons || {})
			.filter(isSafeIconUrl)
			.slice(0, limit);
	},
	rewriteMediaUrls(payload, mapUrl) {
		const nextIcons: Record<string, string> = {};
		for (const [k, url] of Object.entries(payload.icons || {})) {
			nextIcons[k] = mapUrl(url);
		}
		return { ...payload, icons: nextIcons };
	}
};

const emojiConfig: AssetPackKindConfig<'emoji'> = {
	kind: 'emoji',
	label: 'Émojis',
	itemLabel: 'émoji',
	activationMode: 'multi',
	maxItems: 80,
	validatePayload(raw) {
		const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
		const rawList = Array.isArray(obj.emojis) ? obj.emojis : [];
		const emojis: EmojiPackItem[] = [];
		const seenIds = new Set<string>();
		for (let i = 0; i < rawList.length && emojis.length < this.maxItems; i++) {
			const item = rawList[i] as Record<string, unknown> | null;
			if (!item || typeof item !== 'object') continue;
			if (!isSafeMediaUrl(item.url)) continue;
			const id = sanitizeId(item.id, i + 1);
			if (seenIds.has(id)) continue;
			seenIds.add(id);
			const name =
				typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 40) : id;
			emojis.push({ id, name, url: item.url.trim() });
		}
		return { emojis };
	},
	countItems(payload) {
		return (payload.emojis || []).length;
	},
	extractMediaUrls(payload) {
		return (payload.emojis || []).map((e) => e.url).filter(isSafeMediaUrl);
	},
	extractPreviews(payload, limit = 6) {
		return (payload.emojis || [])
			.map((e) => e.url)
			.filter(isSafeMediaUrl)
			.slice(0, limit);
	},
	rewriteMediaUrls(payload, mapUrl) {
		return {
			emojis: (payload.emojis || []).map((e) => ({ ...e, url: mapUrl(e.url) }))
		};
	}
};

const fontConfig: AssetPackKindConfig<'font'> = {
	kind: 'font',
	label: 'Polices',
	itemLabel: 'police',
	activationMode: 'multi',
	maxItems: 25,
	validatePayload(raw) {
		const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
		const rawList = Array.isArray(obj.fonts) ? obj.fonts : [];
		const fonts: FontPackItem[] = [];
		const seenIds = new Set<string>();
		for (let i = 0; i < rawList.length && fonts.length < this.maxItems; i++) {
			const item = rawList[i] as Record<string, unknown> | null;
			if (!item || typeof item !== 'object') continue;
			if (!isSafeMediaUrl(item.url)) continue;
			const id = sanitizeId(item.id, i + 1);
			if (seenIds.has(id)) continue;
			seenIds.add(id);
			const rawName = typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '';
			const name = rawName || id;
			const rawFamily = typeof item.family === 'string' ? item.family.trim() : name;
			const family = SAFE_FONT_FAMILY_RE.test(rawFamily)
				? rawFamily
				: `PackFont_${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
			const format =
				item.format === 'ttf' || item.format === 'otf' || item.format === 'woff2'
					? item.format
					: 'woff2';
			fonts.push({ id, name, family, url: item.url.trim(), format });
		}
		return { fonts };
	},
	countItems(payload) {
		return (payload.fonts || []).length;
	},
	extractMediaUrls(payload) {
		return (payload.fonts || []).map((f) => f.url).filter(isSafeMediaUrl);
	},
	extractPreviews() {
		return [];
	},
	rewriteMediaUrls(payload, mapUrl) {
		return {
			fonts: (payload.fonts || []).map((f) => ({ ...f, url: mapUrl(f.url) }))
		};
	}
};

const filterConfig: AssetPackKindConfig<'filter'> = {
	kind: 'filter',
	label: 'Filtres',
	itemLabel: 'filtre',
	activationMode: 'multi',
	maxItems: 30,
	validatePayload(raw) {
		const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
		const rawList = Array.isArray(obj.filters) ? obj.filters : [];
		const filters: FilterPackItem[] = [];
		const seenIds = new Set<string>();
		for (let i = 0; i < rawList.length && filters.length < this.maxItems; i++) {
			const item = rawList[i] as Record<string, unknown> | null;
			if (!item || typeof item !== 'object') continue;
			const id = sanitizeId(item.id, i + 1);
			if (seenIds.has(id)) continue;
			seenIds.add(id);
			const name =
				typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 40) : id;
			const rawTargets = Array.isArray(item.targets) ? item.targets : ['image', 'video'];
			const targets = rawTargets.filter(
				(t): t is 'image' | 'video' => t === 'image' || t === 'video'
			);
			const entry: FilterPackItem = {
				id,
				name,
				targets: targets.length > 0 ? targets : ['image', 'video']
			};
			const brightness = clampNumber(item.brightness, 0.2, 2.5);
			const contrast = clampNumber(item.contrast, 0.2, 2.5);
			const saturate = clampNumber(item.saturate, 0, 3);
			const sepia = clampNumber(item.sepia, 0, 1);
			const grayscale = clampNumber(item.grayscale, 0, 1);
			const hueRotate = clampNumber(item.hueRotate, -180, 180);
			const blur = clampNumber(item.blur, 0, 20);
			const vignette = clampNumber(item.vignette, 0, 1);
			if (brightness !== undefined) entry.brightness = brightness;
			if (contrast !== undefined) entry.contrast = contrast;
			if (saturate !== undefined) entry.saturate = saturate;
			if (sepia !== undefined) entry.sepia = sepia;
			if (grayscale !== undefined) entry.grayscale = grayscale;
			if (hueRotate !== undefined) entry.hueRotate = hueRotate;
			if (blur !== undefined) entry.blur = blur;
			if (vignette !== undefined) entry.vignette = vignette;
			if (isSafeMediaUrl(item.previewUrl)) entry.previewUrl = item.previewUrl.trim();
			if (isSafeMediaUrl(item.lutUrl)) entry.lutUrl = item.lutUrl.trim();
			filters.push(entry);
		}
		return { filters };
	},
	countItems(payload) {
		return (payload.filters || []).length;
	},
	extractMediaUrls(payload) {
		const urls: string[] = [];
		for (const f of payload.filters || []) {
			if (isSafeMediaUrl(f.previewUrl)) urls.push(f.previewUrl);
			if (isSafeMediaUrl(f.lutUrl)) urls.push(f.lutUrl);
		}
		return urls;
	},
	extractPreviews(payload, limit = 6) {
		return (payload.filters || [])
			.map((f) => f.previewUrl)
			.filter(isSafeMediaUrl)
			.slice(0, limit);
	},
	rewriteMediaUrls(payload, mapUrl) {
		return {
			filters: (payload.filters || []).map((f) => ({
				...f,
				...(f.previewUrl ? { previewUrl: mapUrl(f.previewUrl) } : {}),
				...(f.lutUrl ? { lutUrl: mapUrl(f.lutUrl) } : {})
			}))
		};
	}
};

export const ASSET_PACK_REGISTRY: { [K in AssetPackKind]: AssetPackKindConfig<K> } = {
	icon: iconConfig,
	emoji: emojiConfig,
	font: fontConfig,
	filter: filterConfig
};

export function getAssetPackConfig<K extends AssetPackKind>(kind: K): AssetPackKindConfig<K> {
	return ASSET_PACK_REGISTRY[kind];
}
