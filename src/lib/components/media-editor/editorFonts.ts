/**
 * @module media-editor/editorFonts
 * @description Chargement paresseux (lazy) des polices auto-hébergées de l'éditeur média (@fontsource)
 * et préchargement avant l'export Canvas.
 */

import { EDITOR_FONTS } from '#lib/constants.ts';

let loadPromise: Promise<void> | null = null;

/**
 * Charge les fichiers CSS/woff2 des polices de l'éditeur uniquement à l'ouverture de l'éditeur,
 * sans alourdir le bundle principal de l'application.
 */
export function ensureEditorFontsLoaded(): Promise<void> {
	if (typeof document === 'undefined') return Promise.resolve();
	if (loadPromise) return loadPromise;

	loadPromise = Promise.all([
		import('@fontsource/anton/400.css'),
		import('@fontsource/caveat/700.css'),
		import('@fontsource/pacifico/400.css'),
		import('@fontsource/playfair-display/700.css'),
		import('@fontsource/fredoka/600.css'),
		import('@fontsource/bangers/400.css'),
		import('@fontsource/space-mono/700.css')
	])
		.then(async () => {
			if (!('fonts' in document)) return;
			await Promise.allSettled(
				EDITOR_FONTS.map((f) => document.fonts.load(`${f.weight} 24px ${f.family}`, f.label))
			);
		})
		.catch(() => {
			loadPromise = null;
		});

	return loadPromise;
}

/**
 * S'assure que toutes les polices utilisées par les calques texte sont prêtes dans `document.fonts`
 * avant le dessin haute résolution sur le `<canvas>` d'export.
 */
export async function waitForTextFonts(
	texts: Array<{ text: string; fontFamily: string; fontWeight?: string }>
): Promise<void> {
	const activeTexts = texts.filter((t) => t.text.trim().length > 0);
	if (activeTexts.length === 0 || typeof document === 'undefined') return;

	await ensureEditorFontsLoaded();
	if (!('fonts' in document)) return;

	await Promise.allSettled(
		activeTexts.map((item) =>
			document.fonts.load(`${item.fontWeight || '700'} 48px ${item.fontFamily}`, item.text)
		)
	);
}
