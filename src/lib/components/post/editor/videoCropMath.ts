/**
 * @module components/post/editor/videoCropMath
 * @description Calculs purs de géométrie (ratio 4:5, redimensionnement par coin, ajustement au viewport)
 * et formatage temporel pour `VideoCropModal`.
 */

import type { VideoCropRect } from '#lib/types/index.ts';

export type CropDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';
export type TrimDragMode = 'start' | 'end' | 'playhead';

export const TARGET_ASPECT = 4 / 5;
export const MIN_CROP_SIZE = 0.1;
export const MIN_TRIM_DURATION = 0.5;
export const STAGE_PADDING_PX = 32;
export const FULL_FRAME_EPSILON = 0.002;
export const FULL_TRIM_EPSILON = 0.05;
export const FULL_CROP: VideoCropRect = { x: 0, y: 0, width: 1, height: 1 };

export function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

export function computeCentered45Crop(aspect: number): VideoCropRect {
	if (aspect >= TARGET_ASPECT) {
		const width = clamp(TARGET_ASPECT / aspect, MIN_CROP_SIZE, 1);
		return { x: (1 - width) / 2, y: 0, width, height: 1 };
	}
	const height = clamp(aspect / TARGET_ASPECT, MIN_CROP_SIZE, 1);
	return { x: 0, y: (1 - height) / 2, width: 1, height };
}

export function computeFittedVideoBox(
	stageW: number,
	stageH: number,
	videoAspect: number
): { width: number; height: number } {
	const availW = Math.max(0, stageW - STAGE_PADDING_PX);
	const availH = Math.max(0, stageH - STAGE_PADDING_PX);
	if (availW <= 0 || availH <= 0) {
		return { width: 0, height: 0 };
	}
	const stageAspect = availW / availH;
	if (stageAspect > videoAspect) {
		const height = availH;
		return { width: height * videoAspect, height };
	}
	const width = availW;
	return { width, height: width / videoAspect };
}

export function computeEvenOutputPixels(
	naturalW: number,
	naturalH: number,
	crop: VideoCropRect
): { w: number; h: number } | null {
	if (naturalW <= 0 || naturalH <= 0) return null;
	const w = Math.max(2, Math.floor((naturalW * crop.width) / 2) * 2);
	const h = Math.max(2, Math.floor((naturalH * crop.height) / 2) * 2);
	return { w, h };
}

export function computeDraggedCropRect(
	mode: CropDragMode,
	start: VideoCropRect,
	dx: number,
	dy: number,
	videoAspect: number
): VideoCropRect {
	if (mode === 'move') {
		return {
			x: clamp(start.x + dx, 0, 1 - start.width),
			y: clamp(start.y + dy, 0, 1 - start.height),
			width: start.width,
			height: start.height
		};
	}

	// Redimensionnement verrouillé au ratio 4:5 par rapport au coin opposé fixe
	const normRatio = TARGET_ASPECT / videoAspect;
	const anchorX = mode.includes('e') ? start.x : start.x + start.width;
	const anchorY = mode.includes('s') ? start.y : start.y + start.height;
	const maxW = mode.includes('e') ? 1 - anchorX : anchorX;
	const maxH = mode.includes('s') ? 1 - anchorY : anchorY;

	const maxAllowedW = Math.min(maxW, maxH * normRatio);
	const minAllowedW = Math.min(maxAllowedW, Math.max(MIN_CROP_SIZE, MIN_CROP_SIZE * normRatio));

	const proposedW = mode.includes('e') ? start.width + dx : start.width - dx;
	const proposedH = mode.includes('s') ? start.height + dy : start.height - dy;
	const chosenW = Math.abs(dx) >= Math.abs(dy) ? proposedW : proposedH * normRatio;

	const nextW = clamp(chosenW, minAllowedW, maxAllowedW);
	const nextH = nextW / normRatio;
	const nextX = mode.includes('e') ? anchorX : anchorX - nextW;
	const nextY = mode.includes('s') ? anchorY : anchorY - nextH;

	return {
		x: clamp(nextX, 0, 1 - nextW),
		y: clamp(nextY, 0, 1 - nextH),
		width: nextW,
		height: nextH
	};
}

export function formatVideoTime(seconds: number, withTenths = false): string {
	if (!Number.isFinite(seconds) || seconds < 0) return withTenths ? '0:00.0' : '0:00';
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60);
	if (withTenths) {
		const tenths = Math.floor((seconds % 1) * 10);
		return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
	}
	return `${mins}:${secs.toString().padStart(2, '0')}`;
}
