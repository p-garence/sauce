/**
 * @module lib/constants
 * @description Constantes et énumérations techniques immuables de l'application.
 *
 * NOTE : Les constantes dynamiques configurables par l'instance (performances, pagination,
 * quotas de stockage, visibilités par défaut, configurations de flux) sont désormais
 * gérées dans les paramètres d'instance ($lib/server/instanceSettings et page.data.instanceSettings).
 */

export function clampLimit(
	raw: string | number | null | undefined,
	defaultLimit: number,
	maxLimit: number
): number {
	const parsed = typeof raw === 'number' ? raw : parseInt(String(raw ?? ''), 10);
	if (Number.isNaN(parsed) || parsed < 1) return defaultLimit;
	return Math.min(parsed, maxLimit);
}

export interface EditorFont {
	id: string;
	label: string;
	family: string;
	weight: string;
}

export const EDITOR_FONTS: EditorFont[] = [
	{
		id: 'modern',
		label: 'Moderne',
		family:
			'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
		weight: '700'
	},
	{
		id: 'poster',
		label: 'Affiche',
		family: '"Anton", Impact, "Arial Black", sans-serif',
		weight: '400'
	},
	{
		id: 'handwritten',
		label: 'Attaché',
		family: '"Caveat", "Brush Script MT", cursive',
		weight: '700'
	},
	{
		id: 'brush',
		label: 'Pinceau',
		family: '"Pacifico", "Brush Script MT", cursive',
		weight: '400'
	},
	{
		id: 'editorial',
		label: 'Éditorial',
		family: '"Playfair Display", Georgia, "Times New Roman", serif',
		weight: '700'
	},
	{
		id: 'rounded',
		label: 'Rond',
		family: '"Fredoka", ui-rounded, "Hiragino Maru Gothic ProN", sans-serif',
		weight: '600'
	},
	{
		id: 'comic',
		label: 'BD',
		family: '"Bangers", Impact, fantasy',
		weight: '400'
	},
	{
		id: 'mono',
		label: 'Machine',
		family: '"Space Mono", ui-monospace, "SF Mono", "Courier New", monospace',
		weight: '700'
	}
];

export const EDITOR_COLORS: string[] = [
	'#ffffff',
	'#000000',
	'#facc15',
	'#ef4444',
	'#3b82f6',
	'#22c55e',
	'#ec4899',
	'#a855f7',
	'#f97316'
];

export const VALID_POST_VISIBILITIES = [
	'public',
	'followers',
	'group',
	'private',
	'network'
] as const;

export const VALID_FEED_SORT_MODES = [
	'chrono',
	'trending',
	'oldest',
	'discussed',
	'random'
] as const;

export const VALID_FEED_TIME_WINDOWS = ['24h', '7d', '30d', 'all'] as const;

export const VALID_FEED_SOURCES = ['public', 'following', 'groups', 'blend'] as const;
