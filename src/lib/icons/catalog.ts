/**
 * @module lib/icons/catalog
 * @description Source de vérité unique des icônes personnalisables (catégories, niveau essentiel/avancé, clés i18n et alias rétrocompatibles).
 */

import type { IconCategory, IconId, IconTier } from './types.ts';

export interface IconCatalogEntry {
	id: IconId;
	category: IconCategory;
	tier: IconTier;
	labelKey: string;
}

export const ICON_CATEGORIES: readonly { id: IconCategory; labelKey: string }[] = [
	{ id: 'navigation', labelKey: 'settings.icons.categories.navigation' },
	{ id: 'actions', labelKey: 'settings.icons.categories.actions' },
	{ id: 'media', labelKey: 'settings.icons.categories.media' },
	{ id: 'status', labelKey: 'settings.icons.categories.status' }
] as const;

export const ICON_CATALOG: readonly IconCatalogEntry[] = [
	// 1. Navigation
	{
		id: 'nav.feed',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navFeed'
	},
	{
		id: 'nav.publish',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navPublish'
	},
	{
		id: 'nav.chat',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navChat'
	},
	{
		id: 'nav.explore',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navExplore'
	},
	{
		id: 'nav.notifications',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navNotifications'
	},
	{
		id: 'nav.settings',
		category: 'navigation',
		tier: 'essential',
		labelKey: 'settings.icons.names.navSettings'
	},

	// 2. Actions & Interactions
	{
		id: 'action.like',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionLike'
	},
	{
		id: 'action.like_outline',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionLikeOutline'
	},
	{
		id: 'action.comment',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionComment'
	},
	{
		id: 'action.menu',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionMenu'
	},
	{
		id: 'action.edit',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionEdit'
	},
	{
		id: 'action.delete',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionDelete'
	},
	{
		id: 'action.close',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionClose'
	},
	{
		id: 'action.search',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionSearch'
	},
	{
		id: 'action.add',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionAdd'
	},
	{
		id: 'action.check',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionCheck'
	},
	{
		id: 'action.copy_link',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionCopyLink'
	},
	{
		id: 'action.emoji',
		category: 'actions',
		tier: 'essential',
		labelKey: 'settings.icons.names.actionEmoji'
	},
	{
		id: 'action.up',
		category: 'actions',
		tier: 'advanced',
		labelKey: 'settings.icons.names.actionUp'
	},
	{
		id: 'action.download',
		category: 'actions',
		tier: 'advanced',
		labelKey: 'settings.icons.names.actionDownload'
	},
	{
		id: 'action.attachment',
		category: 'actions',
		tier: 'advanced',
		labelKey: 'settings.icons.names.actionAttachment'
	},
	{
		id: 'action.mic',
		category: 'actions',
		tier: 'advanced',
		labelKey: 'settings.icons.names.actionMic'
	},
	{
		id: 'action.external',
		category: 'actions',
		tier: 'advanced',
		labelKey: 'settings.icons.names.actionExternal'
	},

	// 3. Médias & Lecteur
	{
		id: 'media.camera',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaCamera'
	},
	{
		id: 'media.image',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaImage'
	},
	{
		id: 'media.video',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaVideo'
	},
	{
		id: 'media.carousel',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaCarousel'
	},
	{
		id: 'media.text',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaText'
	},
	{
		id: 'media.prev',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaPrev'
	},
	{
		id: 'media.next',
		category: 'media',
		tier: 'essential',
		labelKey: 'settings.icons.names.mediaNext'
	},
	{
		id: 'media.play',
		category: 'media',
		tier: 'advanced',
		labelKey: 'settings.icons.names.mediaPlay'
	},
	{
		id: 'media.pause',
		category: 'media',
		tier: 'advanced',
		labelKey: 'settings.icons.names.mediaPause'
	},
	{
		id: 'media.volume',
		category: 'media',
		tier: 'advanced',
		labelKey: 'settings.icons.names.mediaVolume'
	},
	{
		id: 'media.mute',
		category: 'media',
		tier: 'advanced',
		labelKey: 'settings.icons.names.mediaMute'
	},

	// 4. Statuts & Relations
	{
		id: 'status.visibility',
		category: 'status',
		tier: 'essential',
		labelKey: 'settings.icons.names.statusVisibility'
	},
	{
		id: 'status.lock',
		category: 'status',
		tier: 'essential',
		labelKey: 'settings.icons.names.statusLock'
	},
	{
		id: 'status.tag',
		category: 'status',
		tier: 'essential',
		labelKey: 'settings.icons.names.statusTag'
	},
	{
		id: 'status.users',
		category: 'status',
		tier: 'essential',
		labelKey: 'settings.icons.names.statusUsers'
	},
	{
		id: 'status.visibility_off',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.statusVisibilityOff'
	},
	{
		id: 'status.palette',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.statusPalette'
	},
	{
		id: 'status.time',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.statusTime'
	},
	{
		id: 'status.server',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.statusServer'
	},
	{
		id: 'status.ban',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.statusBan'
	},
	{
		id: 'source.rss',
		category: 'status',
		tier: 'advanced',
		labelKey: 'settings.icons.names.sourceRss'
	}
] as const;

export const VALID_ICON_IDS = new Set<string>(ICON_CATALOG.map((entry) => entry.id));

/**
 * Alias rétrocompatibles pour les anciens packs d'icônes enregistrés en BDD ou localStorage.
 */
export const LEGACY_ICON_ALIASES: Record<string, IconId> = {
	'action.back': 'media.prev',
	'action.message': 'nav.chat',
	'status.mute': 'media.mute'
};

export function resolveIconId(rawId: string): IconId | null {
	if (VALID_ICON_IDS.has(rawId)) return rawId as IconId;
	return LEGACY_ICON_ALIASES[rawId] ?? null;
}

/**
 * Normalise un dictionnaire d'icônes personnalisées en appliquant les alias rétrocompatibles
 * (une clé canonique existante prime toujours sur un ancien alias).
 */
export function normalizeCustomIconsMap(
	raw: Record<string, string> | null | undefined
): Record<string, string> {
	if (!raw || typeof raw !== 'object') return {};
	const normalized: Record<string, string> = {};

	// 1. D'abord les alias legacy (priorité basse)
	for (const [key, url] of Object.entries(raw)) {
		if (typeof url !== 'string' || !url.trim()) continue;
		const aliasTarget = LEGACY_ICON_ALIASES[key];
		if (aliasTarget && !normalized[aliasTarget]) {
			normalized[aliasTarget] = url;
		}
	}

	// 2. Puis les clés canoniques (priorité haute)
	for (const [key, url] of Object.entries(raw)) {
		if (typeof url !== 'string' || !url.trim()) continue;
		if (VALID_ICON_IDS.has(key)) {
			normalized[key] = url;
		}
	}

	return normalized;
}
