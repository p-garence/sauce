import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	normalizeVideoCrop,
	normalizeVideoTrim,
	buildVideoFilterGraph,
	buildVideoTrimArgs,
	MIN_VIDEO_CROP_FRACTION
} from './videoCrop';
import { compressVideo } from './processing';

const execFileAsync = promisify(execFile);

describe('videoCrop & videoTrim helpers', () => {
	it('retourne null pour les entrées de crop invalides ou vides', () => {
		expect(normalizeVideoCrop(null)).toBeNull();
		expect(normalizeVideoCrop(undefined)).toBeNull();
		expect(normalizeVideoCrop('invalid')).toBeNull();
		expect(normalizeVideoCrop({ x: 0, y: 0, width: 0, height: 0.5 })).toBeNull();
		expect(normalizeVideoCrop({ x: 0, y: 0, width: -0.2, height: 0.5 })).toBeNull();
		expect(normalizeVideoCrop({ x: Number.NaN, y: 0, width: 0.5, height: 0.5 })).toBeNull();
	});

	it('retourne null si le recadrage couvre la totalité du cadre', () => {
		expect(normalizeVideoCrop({ x: 0, y: 0, width: 1, height: 1 })).toBeNull();
		expect(normalizeVideoCrop({ x: 0.001, y: 0.001, width: 0.999, height: 0.999 })).toBeNull();
	});

	it('borne correctement les coordonnées hors limites dans [0..1]', () => {
		const clamped = normalizeVideoCrop({ x: -0.2, y: 0.98, width: 1.5, height: 0.5 });
		expect(clamped).toEqual({
			x: 0,
			y: 1 - MIN_VIDEO_CROP_FRACTION,
			width: 1,
			height: MIN_VIDEO_CROP_FRACTION
		});

		const minSized = normalizeVideoCrop({ x: 0.2, y: 0.3, width: 0.01, height: 0.01 });
		expect(minSized).toEqual({
			x: 0.2,
			y: 0.3,
			width: MIN_VIDEO_CROP_FRACTION,
			height: MIN_VIDEO_CROP_FRACTION
		});
	});

	it('construit un filtre FFmpeg scale seul sans recadrage', () => {
		expect(buildVideoFilterGraph(null)).toBe("scale='min(1280,iw)':-2");
		expect(buildVideoFilterGraph({ x: 0, y: 0, width: 1, height: 1 })).toBe(
			"scale='min(1280,iw)':-2"
		);
	});

	it('construit un filtre FFmpeg crop pair + scale pour un recadrage partiel', () => {
		const vf = buildVideoFilterGraph({ x: 0.25, y: 0.1, width: 0.5, height: 0.8 });
		expect(vf).toBe(
			"crop=max(2\\,trunc(iw*0.5/2)*2):max(2\\,trunc(ih*0.8/2)*2):trunc(iw*0.25/2)*2:trunc(ih*0.1/2)*2,scale='min(1280,iw)':-2"
		);
	});

	it('valide et normalise les plages de trim temporel', () => {
		expect(normalizeVideoTrim(null)).toBeNull();
		expect(normalizeVideoTrim({ start: 2, end: 2.3 })).toBeNull(); // < 0.5s
		expect(normalizeVideoTrim({ start: 5, end: 2 })).toBeNull(); // inversé
		expect(normalizeVideoTrim({ start: Number.NaN, end: 5 })).toBeNull();

		expect(normalizeVideoTrim({ start: -1, end: 3.4567 })).toEqual({ start: 0, end: 3.457 });
		expect(normalizeVideoTrim({ start: 1.25, end: 4.75 })).toEqual({ start: 1.25, end: 4.75 });
	});

	it('construit les arguments FFmpeg -ss et -t pour le trim', () => {
		expect(buildVideoTrimArgs(null)).toEqual({ preInput: [], postInput: [] });
		expect(buildVideoTrimArgs({ start: 0, end: 2.5 })).toEqual({
			preInput: [],
			postInput: ['-t', '2.5']
		});
		expect(buildVideoTrimArgs({ start: 1.2, end: 3.7 })).toEqual({
			preInput: ['-ss', '1.2'],
			postInput: ['-t', '2.5']
		});
	});

	it('recadre en 4:5 et coupe réellement une vidéo MP4 avec FFmpeg', async () => {
		const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-video-crop-'));
		const inputPath = path.join(tmpDir, 'input.mp4');
		const outputPath = path.join(tmpDir, 'output.mp4');

		try {
			// Génère une vidéo 320x180 de 2.0s
			await execFileAsync('ffmpeg', [
				'-f',
				'lavfi',
				'-i',
				'color=c=blue:s=320x180:d=2.0:r=15',
				'-c:v',
				'libx264',
				'-pix_fmt',
				'yuv420p',
				'-y',
				inputPath
			]);

			// Crop 4:5 centré (320 * 0.45 = 144, 180 * 1 = 180 -> 144/180 = 0.8 = 4:5) + trim [0.5s .. 1.5s]
			await compressVideo(inputPath, outputPath, {
				videoCrop: { x: 0.275, y: 0, width: 0.45, height: 1 },
				videoTrim: { start: 0.5, end: 1.5 }
			});

			const { stdout } = await execFileAsync('ffprobe', [
				'-v',
				'error',
				'-select_streams',
				'v:0',
				'-show_entries',
				'stream=width,height:format=duration',
				'-of',
				'json',
				outputPath
			]);

			const probed = JSON.parse(stdout) as {
				streams: Array<{ width: number; height: number }>;
				format: { duration: string };
			};

			expect(probed.streams[0]?.width).toBe(144);
			expect(probed.streams[0]?.height).toBe(180);

			const outDuration = Number(probed.format.duration);
			expect(outDuration).toBeGreaterThanOrEqual(0.85);
			expect(outDuration).toBeLessThanOrEqual(1.15);
		} finally {
			await fs.rm(tmpDir, { recursive: true, force: true });
		}
	}, 20000);

	it('supprime réellement la piste audio avec FFmpeg lorsque videoMuted est activé', async () => {
		const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-video-mute-'));
		const inputPath = path.join(tmpDir, 'input_with_audio.mp4');
		const outputPath = path.join(tmpDir, 'output_muted.mp4');

		try {
			// Génère une vidéo 160x120 de 1.0s AVEC une piste audio sinusoïdale 440Hz
			await execFileAsync('ffmpeg', [
				'-f',
				'lavfi',
				'-i',
				'color=c=red:s=160x120:d=1.0:r=15',
				'-f',
				'lavfi',
				'-i',
				'sine=frequency=440:duration=1.0',
				'-c:v',
				'libx264',
				'-c:a',
				'aac',
				'-pix_fmt',
				'yuv420p',
				'-shortest',
				'-y',
				inputPath
			]);

			await compressVideo(inputPath, outputPath, { videoMuted: true });

			const { stdout } = await execFileAsync('ffprobe', [
				'-v',
				'error',
				'-select_streams',
				'a',
				'-show_entries',
				'stream=codec_type',
				'-of',
				'json',
				outputPath
			]);

			const probed = JSON.parse(stdout) as { streams: Array<{ codec_type: string }> };
			expect(probed.streams).toHaveLength(0);
		} finally {
			await fs.rm(tmpDir, { recursive: true, force: true });
		}
	}, 20000);
});
