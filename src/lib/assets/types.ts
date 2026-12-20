/**
 * @module assets/types
 * @description Types partagés (client/serveur) pour le système unifié d'Asset Packs (icônes, émojis, polices, filtres).
 */

export const ASSET_PACK_KINDS = ['icon', 'emoji', 'font', 'filter'] as const;
export type AssetPackKind = (typeof ASSET_PACK_KINDS)[number];

export interface IconPackPayload {
	icons: Record<string, string>;
	fallback: 'lucide' | 'original';
}

export interface EmojiPackItem {
	id: string;
	name: string;
	url: string;
}

export interface EmojiPackPayload {
	emojis: EmojiPackItem[];
}

export interface FontPackItem {
	id: string;
	name: string;
	family: string;
	url: string;
	format: 'woff2' | 'ttf' | 'otf';
}

export interface FontPackPayload {
	fonts: FontPackItem[];
}

export interface FilterPackItem {
	id: string;
	name: string;
	brightness?: number;
	contrast?: number;
	saturate?: number;
	sepia?: number;
	grayscale?: number;
	hueRotate?: number;
	blur?: number;
	vignette?: number;
	previewUrl?: string;
	lutUrl?: string;
	targets: Array<'image' | 'video'>;
}

export interface FilterPackPayload {
	filters: FilterPackItem[];
}

export type AssetPackPayloadMap = {
	icon: IconPackPayload;
	emoji: EmojiPackPayload;
	font: FontPackPayload;
	filter: FilterPackPayload;
};

export type AssetPackPayload<K extends AssetPackKind = AssetPackKind> = AssetPackPayloadMap[K];

export interface AssetPackOwner {
	id: string;
	username: string | null;
	name: string | null;
	image: string | null;
}

export interface AssetPackSummary<K extends AssetPackKind = AssetPackKind> {
	id: string;
	kind: K;
	ownerId: string;
	owner?: AssetPackOwner | null;
	name: string;
	description: string | null;
	payload: AssetPackPayloadMap[K];
	isPublished: boolean;
	isDeletedByOwner: boolean;
	isInstanceDefault: boolean;
	likesCount: number;
	sourceDomain: string | null;
	remotePackId: string | null;
	createdAt: string | Date;
	updatedAt: string | Date;
}

export interface AssetPackLibraryResponse<K extends AssetPackKind = AssetPackKind> {
	kind: K;
	owned: AssetPackSummary<K>[];
	saved: AssetPackSummary<K>[];
	instanceDefaults: AssetPackSummary<K>[];
	activeIds: string[];
	disabledDefaultIds: string[];
	likedIds: string[];
}
