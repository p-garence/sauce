/**
 * @module lib/dates
 * @description Utilitaires de formatage des dates (relatives et complètes) localisés via i18n,
 * 100 % déterministes (sans dépendance aux données ICU de Node Alpine, compatibles langues régionales).
 */

import frCommon from '#lib/i18n/locales/fr/common.json';
import enCommon from '#lib/i18n/locales/en/common.json';
import { BLANK_LOCALE, getLocaleDefinition, type SupportedLocale } from '#lib/i18n/config.ts';
import { getActiveLocale, t, tArray } from '#lib/i18n/store.svelte.ts';
import {
	lookupArrayFromTrees,
	translateFromTrees,
	type MessageTree,
	type TranslationParams
} from '#lib/i18n/translator.ts';

export interface FormatRelativeDateOptions {
	/** Mode compact pour les espaces réduits (ex: '2 h', '5 j', 'hier', '12 oct.') */
	compact?: boolean;
	/** Seuil en jours à partir duquel basculer vers une date absolue (par défaut : 90 jours / ~3 mois) */
	thresholdDays?: number;
	/** Inclure l'heure dans la date absolue si dépassé le seuil (ex: '15 juillet 2025 à 14:30') */
	includeTimeForAbsolute?: boolean;
	/** Heure de référence (par défaut : maintenant) */
	now?: number | Date;
	/** Locale explicite optionnelle (sinon utilise la locale active du contexte i18n) */
	locale?: SupportedLocale;
}

const STATIC_COMMON_TREES: Record<SupportedLocale, MessageTree> = {
	fr: { common: frCommon },
	en: { common: enCommon },
	blank: { common: frCommon }
};

function resolveDateText(
	key: string,
	params: TranslationParams | undefined,
	explicitLocale?: SupportedLocale
): string {
	if (explicitLocale === BLANK_LOCALE || (!explicitLocale && getActiveLocale() === BLANK_LOCALE)) {
		return '';
	}
	if (explicitLocale) {
		const def = getLocaleDefinition(explicitLocale);
		return translateFromTrees(
			STATIC_COMMON_TREES[explicitLocale],
			STATIC_COMMON_TREES.fr,
			key,
			params,
			def.bcp47
		);
	}
	const translated = t(key, params);
	if (translated !== key) return translated;
	const active = getActiveLocale();
	const def = getLocaleDefinition(active);
	return translateFromTrees(
		STATIC_COMMON_TREES[active] ?? STATIC_COMMON_TREES.fr,
		STATIC_COMMON_TREES.fr,
		key,
		params,
		def.bcp47
	);
}

function resolveDateArray(key: string, explicitLocale?: SupportedLocale): string[] {
	const targetLocale = explicitLocale ?? getActiveLocale();
	if (targetLocale === BLANK_LOCALE) {
		const base = lookupArrayFromTrees(STATIC_COMMON_TREES.fr, STATIC_COMMON_TREES.fr, key) ?? [];
		return base.map(() => '');
	}
	if (explicitLocale) {
		return (
			lookupArrayFromTrees(STATIC_COMMON_TREES[explicitLocale], STATIC_COMMON_TREES.fr, key) ?? []
		);
	}
	const fromStore = tArray(key);
	if (fromStore) return fromStore;
	const active = getActiveLocale();
	return (
		lookupArrayFromTrees(
			STATIC_COMMON_TREES[active] ?? STATIC_COMMON_TREES.fr,
			STATIC_COMMON_TREES.fr,
			key
		) ?? []
	);
}

/**
 * Convertit un input de date (Date, string, timestamp) en objet Date valide ou null.
 */
export function parseDate(date: Date | string | number | null | undefined): Date | null {
	if (date == null) return null;
	const d = date instanceof Date ? date : new Date(date);
	return isNaN(d.getTime()) ? null : d;
}

/**
 * Retourne la date au format ISO-8601 pour l'attribut datetime des balises <time>.
 */
export function formatDateISO(date: Date | string | number | null | undefined): string {
	const d = parseDate(date);
	return d ? d.toISOString() : '';
}

/**
 * Formate une date complète localisée (ex: 'mardi 20 octobre 2026 à 23:42' ou 'Tuesday, October 20, 2026 at 23:42').
 */
export function formatFullDate(
	date: Date | string | number | null | undefined,
	options: { withTime?: boolean; withWeekday?: boolean; locale?: SupportedLocale } = {}
): string {
	const d = parseDate(date);
	if (!d) return '';

	const months = resolveDateArray('common.dates.months', options.locale);
	const weekdays = resolveDateArray('common.dates.weekdays', options.locale);

	const day = d.getDate();
	const month = months[d.getMonth()] ?? '';
	const year = d.getFullYear();

	let result = options.withWeekday
		? resolveDateText(
				'common.dates.fullDateWithWeekday',
				{ weekday: weekdays[d.getDay()] ?? '', day, month, year },
				options.locale
			)
		: resolveDateText('common.dates.fullDate', { day, month, year }, options.locale);

	if (options.withTime) {
		const hours = String(d.getHours()).padStart(2, '0');
		const minutes = String(d.getMinutes()).padStart(2, '0');
		result = resolveDateText(
			'common.dates.fullDateWithTime',
			{ date: result, time: `${hours}:${minutes}` },
			options.locale
		);
	}

	return result;
}

/**
 * Formate une date en relatif pour les dates récentes (« hier », « il y a 10 jours », « il y a 2 heures »)
 * et en date absolue localisée au-delà d'un seuil (par défaut 90 jours / ~3 mois).
 */
export function formatRelativeDate(
	date: Date | string | number | null | undefined,
	options: FormatRelativeDateOptions = {}
): string {
	const target = parseDate(date);
	if (!target) return '';

	const {
		compact = false,
		thresholdDays = 90,
		includeTimeForAbsolute = false,
		now: customNow,
		locale
	} = options;

	const now = customNow ? parseDate(customNow) || new Date() : new Date();
	const diffMs = now.getTime() - target.getTime();
	const diffSec = Math.floor(diffMs / 1000);

	// Date dans le futur proche (décalage d'horloge serveur/client)
	if (diffSec < 5) {
		return resolveDateText('common.dates.now', undefined, locale);
	}

	// Calcul des jours calendaires
	const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startOfTarget = new Date(
		target.getFullYear(),
		target.getMonth(),
		target.getDate()
	).getTime();
	const calendarDaysDiff = Math.round((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

	// Dépassement du seuil (ex: 3 mois / 90 jours) -> Date absolue localisée
	if (calendarDaysDiff >= thresholdDays || diffMs >= thresholdDays * 86400 * 1000) {
		if (compact) {
			const isSameYear = now.getFullYear() === target.getFullYear();
			const day = target.getDate();
			const shortMonths = resolveDateArray('common.dates.shortMonths', locale);
			const shortMonth = shortMonths[target.getMonth()] ?? '';
			return isSameYear
				? resolveDateText('common.dates.shortDate', { day, shortMonth }, locale)
				: resolveDateText(
						'common.dates.shortDateWithYear',
						{ day, shortMonth, year: target.getFullYear() },
						locale
					);
		}
		return formatFullDate(target, { withTime: includeTimeForAbsolute, locale });
	}

	// 1. Moins d'une minute
	if (diffSec < 60) {
		return compact
			? resolveDateText('common.dates.now', undefined, locale)
			: resolveDateText('common.dates.fewSecondsAgo', undefined, locale);
	}

	// 2. Moins d'une heure
	if (diffSec < 3600) {
		const minutes = Math.max(1, Math.floor(diffSec / 60));
		return compact
			? resolveDateText('common.dates.compactMinutes', { count: minutes }, locale)
			: resolveDateText('common.dates.minutesAgo', { count: minutes }, locale);
	}

	// 3. Aujourd'hui (moins de 24h et même jour calendaire)
	if (calendarDaysDiff === 0 && diffSec < 86400) {
		const hours = Math.max(1, Math.floor(diffSec / 3600));
		return compact
			? resolveDateText('common.dates.compactHours', { count: hours }, locale)
			: resolveDateText('common.dates.hoursAgo', { count: hours }, locale);
	}

	// 4. Hier
	if (calendarDaysDiff === 1) {
		return resolveDateText('common.dates.yesterday', undefined, locale);
	}

	// 5. Avant-hier
	if (calendarDaysDiff === 2) {
		return compact
			? resolveDateText('common.dates.compactDays', { count: 2 }, locale)
			: resolveDateText('common.dates.dayBeforeYesterday', undefined, locale);
	}

	// 6. Moins d'un mois (3 à 29 jours)
	if (calendarDaysDiff < 30) {
		return compact
			? resolveDateText('common.dates.compactDays', { count: calendarDaysDiff }, locale)
			: resolveDateText('common.dates.daysAgo', { count: calendarDaysDiff }, locale);
	}

	// 7. Entre 1 mois et le seuil (ex: 90 jours / 3 mois)
	const months = Math.max(1, Math.floor(calendarDaysDiff / 30));
	return compact
		? resolveDateText('common.dates.compactMonths', { count: months }, locale)
		: resolveDateText('common.dates.monthsAgo', { count: months }, locale);
}
