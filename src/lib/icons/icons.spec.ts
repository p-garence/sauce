import { describe, expect, it } from 'vitest';
import {
	ICON_CATALOG,
	LEGACY_ICON_ALIASES,
	normalizeCustomIconsMap,
	resolveIconId
} from './catalog.ts';
import { LUCIDE_ICONS, ORIGINAL_ICONS } from './registry.ts';
import frSettings from '#lib/i18n/locales/fr/settings.json';
import enSettings from '#lib/i18n/locales/en/settings.json';

describe('icons catalog & registry', () => {
	it('garantit que chaque IconId du catalogue existe dans Lucide, Original et les traductions fr/en', () => {
		const seen = new Set<string>();
		const frNames = frSettings.icons.names as Record<string, string>;
		const enNames = enSettings.icons.names as Record<string, string>;

		for (const entry of ICON_CATALOG) {
			expect(seen.has(entry.id), `Doublon d'icône: ${entry.id}`).toBe(false);
			seen.add(entry.id);

			expect(LUCIDE_ICONS[entry.id], `Lucide manquant pour ${entry.id}`).toBeTruthy();
			expect(ORIGINAL_ICONS[entry.id], `Original manquant pour ${entry.id}`).toBeTruthy();

			const shortKey = entry.labelKey.replace('settings.icons.names.', '');
			expect(frNames[shortKey], `Traduction FR manquante pour ${entry.id}`).toBeTruthy();
			expect(enNames[shortKey], `Traduction EN manquante pour ${entry.id}`).toBeTruthy();
		}

		expect(Object.keys(LUCIDE_ICONS).length).toBe(ICON_CATALOG.length);
		expect(Object.keys(ORIGINAL_ICONS).length).toBe(ICON_CATALOG.length);
	});

	it('normalise les anciens alias rétrocompatibles sans écraser une clé canonique existante', () => {
		expect(resolveIconId('action.back')).toBe('media.prev');
		expect(resolveIconId('action.message')).toBe('nav.chat');
		expect(resolveIconId('status.mute')).toBe('media.mute');
		expect(resolveIconId('unknown.icon')).toBeNull();

		for (const target of Object.values(LEGACY_ICON_ALIASES)) {
			expect(resolveIconId(target)).toBe(target);
		}

		const migrated = normalizeCustomIconsMap({
			'action.back': '/media/legacy-back.png',
			'action.message': '/media/legacy-msg.png',
			'status.mute': '/media/legacy-mute.png',
			'nav.chat': '/media/canonical-chat.png',
			'unknown.id': '/media/ignored.png'
		});

		expect(migrated).toEqual({
			'media.prev': '/media/legacy-back.png',
			'nav.chat': '/media/canonical-chat.png',
			'media.mute': '/media/legacy-mute.png'
		});
	});
});
