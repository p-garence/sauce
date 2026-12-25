#!/usr/bin/env node
/**
 * Script d'audit i18n : vérifie la parité des clés et placeholders entre `fr` et toutes les autres langues.
 * Usage : node scripts/check-i18n.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

const localesDir = path.resolve('src/lib/i18n/locales');
const locales = fs
	.readdirSync(localesDir, { withFileTypes: true })
	.filter((d) => d.isDirectory())
	.map((d) => d.name)
	.sort();

const refLocale = 'fr';
const refFiles = fs
	.readdirSync(path.join(localesDir, refLocale))
	.filter((f) => f.endsWith('.json'))
	.sort();

function extractPlaceholders(str) {
	return [...new Set(str.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [])].sort();
}

function collectLeaves(obj, prefix = '') {
	const map = new Map();
	for (const [k, v] of Object.entries(obj)) {
		const full = prefix ? `${prefix}.${k}` : k;
		if (typeof v === 'string') {
			map.set(full, extractPlaceholders(v));
		} else if (Array.isArray(v)) {
			map.set(full, [`__array:${v.length}`]);
		} else if (
			v &&
			typeof v === 'object' &&
			typeof v.one === 'string' &&
			typeof v.other === 'string'
		) {
			map.set(full, extractPlaceholders(`${v.zero ?? ''} ${v.one} ${v.other}`));
		} else if (v && typeof v === 'object') {
			for (const [ck, cv] of collectLeaves(v, full)) {
				map.set(ck, cv);
			}
		}
	}
	return map;
}

let errors = 0;

for (const locale of locales) {
	if (locale === refLocale) continue;
	for (const file of refFiles) {
		const refPath = path.join(localesDir, refLocale, file);
		const targetPath = path.join(localesDir, locale, file);
		if (!fs.existsSync(targetPath)) {
			console.error(`❌ Fichier manquant : ${locale}/${file}`);
			errors++;
			continue;
		}
		const refLeaves = collectLeaves(JSON.parse(fs.readFileSync(refPath, 'utf8')));
		const targetLeaves = collectLeaves(JSON.parse(fs.readFileSync(targetPath, 'utf8')));

		for (const [key, placeholders] of refLeaves) {
			if (!targetLeaves.has(key)) {
				console.error(`❌ Clé manquante dans ${locale}/${file} : ${key}`);
				errors++;
			} else if (JSON.stringify(targetLeaves.get(key)) !== JSON.stringify(placeholders)) {
				console.error(
					`❌ Placeholders divergents dans ${locale}/${file} (${key}) : attendu ${JSON.stringify(placeholders)}, reçu ${JSON.stringify(targetLeaves.get(key))}`
				);
				errors++;
			}
		}
		for (const key of targetLeaves.keys()) {
			if (!refLeaves.has(key)) {
				console.error(`⚠️  Clé orpheline dans ${locale}/${file} : ${key}`);
				errors++;
			}
		}
	}
}

if (errors > 0) {
	console.error(`\nAudit i18n échoué : ${errors} problème(s) détecté(s).`);
	process.exit(1);
}

console.log(`✅ Audit i18n OK (${locales.join(', ')} — ${refFiles.length} namespaces vérifiés).`);
