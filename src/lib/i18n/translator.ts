/**
 * @module i18n/translator
 * @description Moteur pur de résolution des clés de traduction, interpolation `{var}` et pluriels via `Intl.PluralRules`.
 */

export interface PluralMessage {
	zero?: string;
	one: string;
	other: string;
}

export type MessageValue = string | string[] | PluralMessage;

export interface MessageTree {
	[key: string]: MessageValue | MessageTree;
}

export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export function isPluralMessage(val: unknown): val is PluralMessage {
	return (
		typeof val === 'object' &&
		val !== null &&
		!Array.isArray(val) &&
		typeof (val as PluralMessage).one === 'string' &&
		typeof (val as PluralMessage).other === 'string'
	);
}

export function lookupPath(
	tree: MessageTree | null | undefined,
	path: string
): MessageValue | null {
	if (!tree || !path) return null;
	const parts = path.split('.');
	let current: unknown = tree;

	for (const part of parts) {
		if (typeof current !== 'object' || current === null || Array.isArray(current)) {
			return null;
		}
		current = (current as Record<string, unknown>)[part];
		if (current === undefined) return null;
	}

	if (typeof current === 'string' || Array.isArray(current) || isPluralMessage(current)) {
		return current as MessageValue;
	}
	return null;
}

function selectPluralForm(msg: PluralMessage, count: number, bcp47: string): string {
	if (count === 0 && typeof msg.zero === 'string') {
		return msg.zero;
	}
	try {
		const category = new Intl.PluralRules(bcp47).select(count);
		if (category === 'one') return msg.one;
		return msg.other;
	} catch {
		return count === 1 ? msg.one : msg.other;
	}
}

export function interpolate(template: string, params?: TranslationParams): string {
	if (!params) return template;
	return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
		const val = params[key];
		if (val === undefined || val === null) return match;
		return String(val);
	});
}

export function translateFromTrees(
	primary: MessageTree | null | undefined,
	fallback: MessageTree | null | undefined,
	key: string,
	params?: TranslationParams,
	bcp47 = 'fr-FR'
): string {
	const raw = lookupPath(primary, key) ?? lookupPath(fallback, key);
	if (raw === null) return key;

	if (typeof raw === 'string') {
		return interpolate(raw, params);
	}
	if (isPluralMessage(raw)) {
		const rawCount = params?.count;
		const count = typeof rawCount === 'number' ? rawCount : Number(rawCount ?? 0);
		const chosen = selectPluralForm(raw, Number.isFinite(count) ? count : 0, bcp47);
		return interpolate(chosen, params);
	}
	return key;
}

export function lookupArrayFromTrees(
	primary: MessageTree | null | undefined,
	fallback: MessageTree | null | undefined,
	key: string
): string[] | null {
	const raw = lookupPath(primary, key) ?? lookupPath(fallback, key);
	return Array.isArray(raw) ? raw : null;
}
