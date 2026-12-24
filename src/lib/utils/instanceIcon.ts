/**
 * @module utils/instanceIcon
 * @description Résout les URLs des variantes d'icône d'instance (favicon, Apple Touch Icon, PWA 192/512) avec conservation du cache-buster.
 */

export interface InstanceIconUrls {
	hasCustomIcon: boolean;
	logoUrl: string | null;
	faviconHref: string;
	faviconType: 'image/png' | 'image/svg+xml';
	appleTouchIconHref: string;
	icon192: string;
	icon512: string;
}

export function getInstanceIconUrls(rawIconUrl?: string | null): InstanceIconUrls {
	const trimmed = (rawIconUrl || '').trim();
	if (!trimmed) {
		return {
			hasCustomIcon: false,
			logoUrl: null,
			faviconHref: '/favicon.svg',
			faviconType: 'image/svg+xml',
			appleTouchIconHref: '/apple-touch-icon.png',
			icon192: '/icon-192.png',
			icon512: '/icon-512.png'
		};
	}

	const versionSuffix = trimmed.includes('?') ? `?${trimmed.split('?')[1]}` : '';
	return {
		hasCustomIcon: true,
		logoUrl: trimmed,
		faviconHref: `/media/instance-icon-192.png${versionSuffix}`,
		faviconType: 'image/png',
		appleTouchIconHref: `/media/instance-icon-180.png${versionSuffix}`,
		icon192: `/media/instance-icon-192.png${versionSuffix}`,
		icon512: `/media/instance-icon-512.png${versionSuffix}`
	};
}
