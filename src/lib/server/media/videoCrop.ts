/**
 * @module server/media/videoCrop
 * @description Validation, normalisation et construction de la chaîne de filtres FFmpeg
 * pour le recadrage spatial manuel des vidéos.
 */

import type { VideoCropRect, VideoTrimRange } from '#lib/types/index.ts';

export const MIN_VIDEO_CROP_FRACTION = 0.05;
export const MIN_VIDEO_TRIM_DURATION_SEC = 0.5;
const FULL_FRAME_EPSILON = 0.002;
const SCALE_FILTER = "scale='min(1280,iw)':-2";

function roundCoord(value: number): number {
	return Math.round(value * 1_000_000) / 1_000_000;
}

function roundSeconds(value: number): number {
	return Math.round(value * 1_000) / 1_000;
}

/**
 * Valide et normalise un rectangle de recadrage vidéo dans `[0..1]`.
 * Retourne `null` si l'entrée est invalide ou couvre la quasi-totalité du cadre (aucun recadrage nécessaire).
 */
export function normalizeVideoCrop(raw: unknown): VideoCropRect | null {
	if (!raw || typeof raw !== 'object') return null;

	const candidate = raw as Record<string, unknown>;
	const rawX = candidate.x;
	const rawY = candidate.y;
	const rawWidth = candidate.width;
	const rawHeight = candidate.height;

	if (
		typeof rawX !== 'number' ||
		typeof rawY !== 'number' ||
		typeof rawWidth !== 'number' ||
		typeof rawHeight !== 'number' ||
		!Number.isFinite(rawX) ||
		!Number.isFinite(rawY) ||
		!Number.isFinite(rawWidth) ||
		!Number.isFinite(rawHeight)
	) {
		return null;
	}

	if (rawWidth <= 0 || rawHeight <= 0) {
		return null;
	}

	const x = Math.min(Math.max(rawX, 0), 1 - MIN_VIDEO_CROP_FRACTION);
	const y = Math.min(Math.max(rawY, 0), 1 - MIN_VIDEO_CROP_FRACTION);
	const width = Math.min(Math.max(rawWidth, MIN_VIDEO_CROP_FRACTION), 1 - x);
	const height = Math.min(Math.max(rawHeight, MIN_VIDEO_CROP_FRACTION), 1 - y);

	const normalized: VideoCropRect = {
		x: roundCoord(x),
		y: roundCoord(y),
		width: roundCoord(width),
		height: roundCoord(height)
	};

	if (
		normalized.x <= FULL_FRAME_EPSILON &&
		normalized.y <= FULL_FRAME_EPSILON &&
		normalized.width >= 1 - FULL_FRAME_EPSILON &&
		normalized.height >= 1 - FULL_FRAME_EPSILON
	) {
		return null;
	}

	return normalized;
}

/**
 * Valide et normalise une plage de découpe temporelle `{ start, end }` en secondes.
 * Retourne `null` si l'entrée est invalide ou si la durée retenue est inférieure au minimum autorisé.
 */
export function normalizeVideoTrim(raw: unknown): VideoTrimRange | null {
	if (!raw || typeof raw !== 'object') return null;

	const candidate = raw as Record<string, unknown>;
	const rawStart = candidate.start;
	const rawEnd = candidate.end;

	if (
		typeof rawStart !== 'number' ||
		typeof rawEnd !== 'number' ||
		!Number.isFinite(rawStart) ||
		!Number.isFinite(rawEnd)
	) {
		return null;
	}

	const start = Math.max(0, rawStart);
	const end = rawEnd;
	const duration = end - start;

	if (duration < MIN_VIDEO_TRIM_DURATION_SEC) {
		return null;
	}

	return {
		start: roundSeconds(start),
		end: roundSeconds(end)
	};
}

/**
 * Construit les arguments FFmpeg de découpe temporelle (`-ss` avant `-i` pour seek rapide et précis
 * lors du réencodage, et `-t` pour la durée exacte de l'extrait).
 */
export function buildVideoTrimArgs(rawTrim?: VideoTrimRange | null): {
	preInput: string[];
	postInput: string[];
} {
	const trim = normalizeVideoTrim(rawTrim);
	if (!trim) {
		return { preInput: [], postInput: [] };
	}

	const duration = roundSeconds(trim.end - trim.start);
	return {
		preInput: trim.start > 0 ? ['-ss', String(trim.start)] : [],
		postInput: ['-t', String(duration)]
	};
}

/**
 * Construit la valeur du flag FFmpeg `-vf` combinant le recadrage spatial (à dimensions paires
 * compatibles H.264 `yuv420p`) et le redimensionnement maximal à 1280px de large.
 */
export function buildVideoFilterGraph(rawCrop?: VideoCropRect | null): string {
	const crop = normalizeVideoCrop(rawCrop);
	if (!crop) {
		return SCALE_FILTER;
	}

	const cropW = `max(2\\,trunc(iw*${crop.width}/2)*2)`;
	const cropH = `max(2\\,trunc(ih*${crop.height}/2)*2)`;
	const cropX = `trunc(iw*${crop.x}/2)*2`;
	const cropY = `trunc(ih*${crop.y}/2)*2`;

	return `crop=${cropW}:${cropH}:${cropX}:${cropY},${SCALE_FILTER}`;
}
