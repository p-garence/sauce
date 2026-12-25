import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAcceptLanguage, resolveRequestLocale, SUPPORTED_LOCALES } from './config.ts';
import { isPluralMessage, translateFromTrees, type MessageTree } from './translator.ts';
import { formatFullDate, formatRelativeDate } from '../dates.ts';

function collectLeafKeys(tree: Record<string, unknown>, prefix = ''): Map<string, string[]> {
	const out = new Map<string, string[]>();
	for (const [key, val] of Object.entries(tree)) {
		const fullKey = prefix ? `${prefix}.${key}` : key;
		if (typeof val === 'string') {
			out.set(fullKey, extractPlaceholders(val));
		} else if (Array.isArray(val)) {
			out.set(fullKey, [`__array:${val.length}`]);
		} else if (isPluralMessage(val)) {
			const combined = [val.zero ?? '', val.one, val.other].join(' ');
			out.set(fullKey, extractPlaceholders(combined));
		} else if (typeof val === 'object' && val !== null) {
			for (const [k, v] of collectLeafKeys(val as Record<string, unknown>, fullKey)) {
				out.set(k, v);
			}
		}
	}
	return out;
}

function extractPlaceholders(text: string): string[] {
	const matches = text.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
	return [...new Set(matches)].sort();
}

describe('i18n config & resolution', () => {
	it('respecte la priorité compte > cookie > langue par défaut instance > Accept-Language', () => {
		expect(
			resolveRequestLocale({
				userLocale: 'en',
				cookieLocale: 'fr',
				instanceDefaultLocale: 'fr',
				acceptLanguage: 'fr-FR'
			})
		).toBe('en');

		expect(
			resolveRequestLocale({
				userLocale: null,
				cookieLocale: 'en',
				instanceDefaultLocale: 'fr',
				acceptLanguage: 'fr-FR'
			})
		).toBe('en');

		// Une langue fixe définie par l'admin prime sur Accept-Language (essentiel pour les langues régionales)
		expect(
			resolveRequestLocale({
				userLocale: null,
				cookieLocale: null,
				instanceDefaultLocale: 'en',
				acceptLanguage: 'fr-FR,fr;q=0.9'
			})
		).toBe('en');

		// En mode 'auto', Accept-Language est utilisé
		expect(
			resolveRequestLocale({
				userLocale: null,
				cookieLocale: null,
				instanceDefaultLocale: 'auto',
				acceptLanguage: 'de-DE,en-GB;q=0.8,fr;q=0.5'
			})
		).toBe('en');
	});

	it('parse correctement Accept-Language avec pondération q', () => {
		expect(parseAcceptLanguage('es-ES;q=0.9,en-US;q=0.8,fr;q=0.7')).toBe('en');
		expect(parseAcceptLanguage('es-ES,de-DE')).toBeNull();
	});
});

describe('i18n translator', () => {
	it('interpole les variables, gère les pluriels et retombe sur le dictionnaire de repli', () => {
		const en: MessageTree = {
			hello: 'Hello {name}',
			likes: { zero: 'No likes', one: '{count} like', other: '{count} likes' }
		};
		const fr: MessageTree = {
			hello: 'Bonjour {name}',
			onlyFr: 'Texte de repli'
		};

		expect(translateFromTrees(en, fr, 'hello', { name: 'Alice' }, 'en-US')).toBe('Hello Alice');
		expect(translateFromTrees(en, fr, 'likes', { count: 0 }, 'en-US')).toBe('No likes');
		expect(translateFromTrees(en, fr, 'likes', { count: 1 }, 'en-US')).toBe('1 like');
		expect(translateFromTrees(en, fr, 'likes', { count: 5 }, 'en-US')).toBe('5 likes');
		expect(translateFromTrees(en, fr, 'onlyFr', undefined, 'en-US')).toBe('Texte de repli');
	});

	it('formate correctement les dates en français et en anglais', () => {
		const date = new Date(2026, 9, 20, 14, 30); // mardi 20 octobre 2026
		expect(formatFullDate(date, { withWeekday: true, withTime: true, locale: 'fr' })).toBe(
			'mardi 20 octobre 2026 à 14:30'
		);
		expect(formatFullDate(date, { withWeekday: true, withTime: true, locale: 'en' })).toBe(
			'Tuesday, October 20, 2026 at 14:30'
		);

		const now = new Date(2026, 9, 20, 15, 0);
		expect(formatRelativeDate(date, { now, locale: 'fr' })).toBe('il y a 30 minutes');
		expect(formatRelativeDate(date, { now, locale: 'en' })).toBe('30 minutes ago');
	});
});

describe('i18n dictionary parity', () => {
	it('garantit que toutes les langues ont exactement les mêmes clés et placeholders que fr', () => {
		const localesDir = path.resolve(import.meta.dirname, 'locales');
		const frDir = path.join(localesDir, 'fr');
		const frFiles = fs
			.readdirSync(frDir)
			.filter((f) => f.endsWith('.json'))
			.sort();

		for (const def of SUPPORTED_LOCALES) {
			if (def.code === 'fr' || def.virtual) continue;
			const targetDir = path.join(localesDir, def.code);
			const targetFiles = fs
				.readdirSync(targetDir)
				.filter((f) => f.endsWith('.json'))
				.sort();

			expect(targetFiles).toEqual(frFiles);

			for (const file of frFiles) {
				const frJson = JSON.parse(fs.readFileSync(path.join(frDir, file), 'utf8')) as Record<
					string,
					unknown
				>;
				const targetJson = JSON.parse(
					fs.readFileSync(path.join(targetDir, file), 'utf8')
				) as Record<string, unknown>;

				const frKeys = collectLeafKeys(frJson);
				const targetKeys = collectLeafKeys(targetJson);

				expect([...targetKeys.keys()].sort(), `${def.code}/${file}`).toEqual(
					[...frKeys.keys()].sort()
				);

				for (const [k, placeholders] of frKeys) {
					expect(targetKeys.get(k), `${def.code}/${file} -> ${k}`).toEqual(placeholders);
				}
			}
		}
	});
});
