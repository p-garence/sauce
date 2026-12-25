/**
 * @module server/media/processing
 * @description Optimisation d'images (Sharp/WebP) et traitement des miniatures/vidéos.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import type { CarouselItem, VideoCropRect, VideoTrimRange } from '#lib/types/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { formatBytes } from '#lib/utils/format.ts';
import { UPLOAD_DIR } from './config';
import { assertInstanceStorageAvailable, invalidateStorageUsageCache } from './instanceQuota';
import { buildVideoFilterGraph, buildVideoTrimArgs } from './videoCrop';

export interface CompressVideoOptions {
	videoCrop?: VideoCropRect | null;
	videoTrim?: VideoTrimRange | null;
	videoMuted?: boolean;
}

/**
 * Compresse une vidéo en utilisant FFmpeg natif (H.264 / AAC), avec recadrage spatial et découpe temporelle optionnels.
 * @param inputPath Chemin absolu du fichier source
 * @param outputPath Chemin absolu du fichier de destination
 * @param options Options de recadrage spatial et de découpe temporelle
 */
export function compressVideo(
	inputPath: string,
	outputPath: string,
	options?: CompressVideoOptions
): Promise<void> {
	return new Promise((resolve, reject) => {
		const videoFilter = buildVideoFilterGraph(options?.videoCrop);
		const trimArgs = buildVideoTrimArgs(options?.videoTrim);

		const audioArgs = options?.videoMuted ? ['-an'] : ['-acodec', 'aac'];

		// Arguments standards pour le web (compatibilité universelle, plafond 720p/1280px et encodage rapide)
		const args = [
			...trimArgs.preInput,
			'-i',
			inputPath,
			...trimArgs.postInput,
			'-vf',
			videoFilter,
			'-vcodec',
			'libx264',
			'-crf',
			'28', // Compression: 0-51 (28 est un bon compromis poids/qualité)
			'-preset',
			'veryfast',
			...audioArgs,
			'-pix_fmt',
			'yuv420p', // Crucial pour la compatibilité Safari / iOS
			'-movflags',
			'+faststart', // Permet la lecture avant la fin du téléchargement
			'-y', // Force l'écrasement
			outputPath
		];

		const ffmpeg = spawn('ffmpeg', args);

		ffmpeg.on('close', (code) => {
			if (code === 0) resolve();
			else reject(new Error(`FFmpeg a échoué avec le code: ${code}`));
		});

		ffmpeg.on('error', (err) => {
			reject(new Error(`Impossible de lancer FFmpeg: ${err.message}`));
		});
	});
}

/**
 * Extrait une image poster (WebP léger) depuis une vidéo à 1s (ou 0s en repli)
 */
export function extractVideoPoster(inputPath: string, outputPath: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const args = [
			'-ss',
			'00:00:01',
			'-i',
			inputPath,
			'-vframes',
			'1',
			'-vf',
			'scale=720:-1',
			'-q:v',
			'75',
			'-y',
			outputPath
		];

		const ffmpeg = spawn('ffmpeg', args);

		ffmpeg.on('close', (code) => {
			if (code === 0) resolve();
			else {
				// Repli si la vidéo dure moins d'une seconde
				const fallbackArgs = [
					'-ss',
					'00:00:00',
					'-i',
					inputPath,
					'-vframes',
					'1',
					'-vf',
					'scale=720:-1',
					'-q:v',
					'75',
					'-y',
					outputPath
				];
				const fallbackFfmpeg = spawn('ffmpeg', fallbackArgs);
				fallbackFfmpeg.on('close', (c) => {
					if (c === 0) resolve();
					else reject(new Error(`Extraction poster échouée avec code: ${c}`));
				});
				fallbackFfmpeg.on('error', reject);
			}
		});

		ffmpeg.on('error', (err) => {
			reject(new Error(`Impossible de lancer FFmpeg pour le poster: ${err.message}`));
		});
	});
}

export interface SaveUploadedFileOptions {
	videoCrop?: VideoCropRect | null;
	videoTrim?: VideoTrimRange | null;
	videoMuted?: boolean;
}

/**
 * Écrit un fichier uploadé sur le disque, convertit les images en WebP
 * et compresse les vidéos en MP4 optimisé (avec recadrage spatial et trim optionnels).
 */
export async function saveUploadedFile(
	file: File,
	options?: SaveUploadedFileOptions
): Promise<CarouselItem> {
	const settings = await getInstanceSettings();
	const maxMediaSizeMb = settings.mediaSettings.maxMediaSizeMb;
	const maxBytes = maxMediaSizeMb * 1024 * 1024;
	const rawSafetyBytes = Math.max(maxBytes * 5, 200 * 1024 * 1024);
	if (file.size > rawSafetyBytes) {
		throw new Error('Fichier brut trop volumineux');
	}
	await assertInstanceStorageAvailable(0);
	await fs.mkdir(UPLOAD_DIR, { recursive: true });

	const buffer = Buffer.from(await file.arrayBuffer());
	const isVideo = file.type.startsWith('video');
	const id = crypto.randomUUID();

	if (isVideo) {
		// TRAITEMENT VIDÉO (FFmpeg)
		const tempFilename = `temp_${id}${path.extname(file.name) || '.mp4'}`;
		const finalFilename = `${id}.mp4`;
		const posterFilename = `${id}_poster.webp`;

		const tempFilePath = path.join(UPLOAD_DIR, tempFilename);
		const finalFilePath = path.join(UPLOAD_DIR, finalFilename);
		const posterFilePath = path.join(UPLOAD_DIR, posterFilename);

		// 1. Sauvegarder le fichier brut temporairement
		await fs.writeFile(tempFilePath, buffer);

		try {
			// 2. Compresser (et recadrer / couper si demandé) avec FFmpeg
			await compressVideo(tempFilePath, finalFilePath, {
				videoCrop: options?.videoCrop,
				videoTrim: options?.videoTrim,
				videoMuted: options?.videoMuted
			});
			// 3. Extraire une vignette poster WebP
			await extractVideoPoster(finalFilePath, posterFilePath).catch((err) => {
				console.warn('Génération poster vidéo ignorée:', err);
			});
		} finally {
			// 4. Quoi qu'il arrive (succès ou échec), on nettoie le fichier temporaire
			await fs.unlink(tempFilePath).catch(() => {});
		}

		const s = await fs.stat(finalFilePath);
		if (s.size > maxBytes) {
			await fs.unlink(finalFilePath).catch(() => {});
			await fs.unlink(posterFilePath).catch(() => {});
			throw new Error(
				`Le fichier compressé (${formatBytes(s.size)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		invalidateStorageUsageCache();
		try {
			await assertInstanceStorageAvailable(0);
		} catch (err) {
			await fs.unlink(finalFilePath).catch(() => {});
			await fs.unlink(posterFilePath).catch(() => {});
			invalidateStorageUsageCache();
			throw err;
		}

		return {
			type: 'video',
			content: `/media/${finalFilename}`,
			poster: `/media/${posterFilename}`,
			...(options?.videoMuted ? { hasAudio: false } : {})
		};
	} else {
		const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
		if (isSvg) {
			if (buffer.length > maxBytes) {
				throw new Error(
					`Le fichier (${formatBytes(buffer.length)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
				);
			}
			await assertInstanceStorageAvailable(buffer.length);
			const filename = `${id}.svg`;
			const filePath = path.join(UPLOAD_DIR, filename);
			await fs.writeFile(filePath, buffer);
			invalidateStorageUsageCache();
			return { type: 'image', content: `/media/${filename}` };
		}

		// TRAITEMENT IMAGE (Sharp)
		const filename = `${id}.webp`;
		const filePath = path.join(UPLOAD_DIR, filename);

		// Convertit en WebP, redimensionne intelligemment et compresse
		await sharp(buffer)
			.resize(1080, 1350, {
				fit: 'inside', // Ne dépasse jamais le format max
				withoutEnlargement: true // Ne grossit pas les petites images
			})
			.webp({ quality: 80 }) // Qualité à 80% (très léger, invisible à l'oeil nu)
			.toFile(filePath);

		const s = await fs.stat(filePath);
		if (s.size > maxBytes) {
			await fs.unlink(filePath).catch(() => {});
			throw new Error(
				`Le fichier compressé (${formatBytes(s.size)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		invalidateStorageUsageCache();
		try {
			await assertInstanceStorageAvailable(0);
		} catch (err) {
			await fs.unlink(filePath).catch(() => {});
			invalidateStorageUsageCache();
			throw err;
		}

		return { type: 'image', content: `/media/${filename}` };
	}
}

export interface SavedMediaFile {
	type: 'image' | 'video' | 'audio' | 'file';
	content: string; // /media/...
	name: string; // nom d'origine
	size: number; // taille en octets
}

/**
 * Enregistre un fichier envoyé dans un chat (photo, vidéo ou fichier générique).
 * Les photos sont optimisées en WebP, les vidéos en MP4 (FFmpeg),
 * et les autres fichiers conservent leur extension sûre.
 */
export async function saveChatFile(file: File): Promise<SavedMediaFile> {
	const settings = await getInstanceSettings();
	const maxMediaSizeMb = settings.mediaSettings.maxMediaSizeMb;
	const maxBytes = maxMediaSizeMb * 1024 * 1024;
	const rawSafetyBytes = Math.max(maxBytes * 5, 200 * 1024 * 1024);
	if (file.size > rawSafetyBytes) {
		throw new Error('Fichier brut trop volumineux');
	}
	await assertInstanceStorageAvailable(0);
	await fs.mkdir(UPLOAD_DIR, { recursive: true });

	const buffer = Buffer.from(await file.arrayBuffer());
	const isVideo = file.type.startsWith('video');
	const isImage = file.type.startsWith('image');
	const isAudio = file.type.startsWith('audio') || /\.(webm|ogg|wav|mp3|m4a|aac)$/i.test(file.name);
	const id = crypto.randomUUID();

	if (isVideo) {
		const tempFilename = `temp_${id}${path.extname(file.name) || '.mp4'}`;
		const finalFilename = `${id}.mp4`;
		const tempFilePath = path.join(UPLOAD_DIR, tempFilename);
		const finalFilePath = path.join(UPLOAD_DIR, finalFilename);

		await fs.writeFile(tempFilePath, buffer);
		try {
			await compressVideo(tempFilePath, finalFilePath);
		} finally {
			await fs.unlink(tempFilePath).catch(() => {});
		}

		const s = await fs.stat(finalFilePath);
		if (s.size > maxBytes) {
			await fs.unlink(finalFilePath).catch(() => {});
			throw new Error(
				`Le fichier compressé (${formatBytes(s.size)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		invalidateStorageUsageCache();
		try {
			await assertInstanceStorageAvailable(0);
		} catch (err) {
			await fs.unlink(finalFilePath).catch(() => {});
			invalidateStorageUsageCache();
			throw err;
		}
		return {
			type: 'video',
			content: `/media/${finalFilename}`,
			name: file.name,
			size: s.size
		};
	} else if (isImage) {
		const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
		if (isSvg) {
			if (buffer.length > maxBytes) {
				throw new Error(
					`Le fichier (${formatBytes(buffer.length)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
				);
			}
			await assertInstanceStorageAvailable(buffer.length);
			const finalFilename = `${id}.svg`;
			const filePath = path.join(UPLOAD_DIR, finalFilename);
			await fs.writeFile(filePath, buffer);
			invalidateStorageUsageCache();
			const s = await fs.stat(filePath);
			return {
				type: 'image',
				content: `/media/${finalFilename}`,
				name: file.name,
				size: s.size
			};
		}

		const finalFilename = `${id}.webp`;
		const filePath = path.join(UPLOAD_DIR, finalFilename);

		await sharp(buffer)
			.resize(1920, 1920, {
				fit: 'inside',
				withoutEnlargement: true
			})
			.webp({ quality: 80 })
			.toFile(filePath);

		const s = await fs.stat(filePath);
		if (s.size > maxBytes) {
			await fs.unlink(filePath).catch(() => {});
			throw new Error(
				`Le fichier compressé (${formatBytes(s.size)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		invalidateStorageUsageCache();
		try {
			await assertInstanceStorageAvailable(0);
		} catch (err) {
			await fs.unlink(filePath).catch(() => {});
			invalidateStorageUsageCache();
			throw err;
		}
		return {
			type: 'image',
			content: `/media/${finalFilename}`,
			name: file.name,
			size: s.size
		};
	} else if (isAudio) {
		if (buffer.length > maxBytes) {
			throw new Error(
				`Le fichier (${formatBytes(buffer.length)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		await assertInstanceStorageAvailable(buffer.length);
		// Enregistrement / message vocal ou fichier audio
		const rawExt = path.extname(file.name) || '.webm';
		const safeExt = rawExt.toLowerCase().slice(0, 10);
		const finalFilename = `${id}${safeExt}`;
		const filePath = path.join(UPLOAD_DIR, finalFilename);

		await fs.writeFile(filePath, buffer);
		invalidateStorageUsageCache();
		const s = await fs.stat(filePath);
		return {
			type: 'audio',
			content: `/media/${finalFilename}`,
			name: file.name || 'Message vocal',
			size: s.size
		};
	} else {
		if (buffer.length > maxBytes) {
			throw new Error(
				`Le fichier (${formatBytes(buffer.length)}) dépasse la limite de ${maxMediaSizeMb} Mo.`
			);
		}
		await assertInstanceStorageAvailable(buffer.length);
		// Fichier brut (PDF, zip, doc, txt, etc.)
		const rawExt = path.extname(file.name) || '';
		const safeExt = rawExt.toLowerCase().slice(0, 10);
		const finalFilename = `${id}${safeExt}`;
		const filePath = path.join(UPLOAD_DIR, finalFilename);

		await fs.writeFile(filePath, buffer);
		invalidateStorageUsageCache();
		return {
			type: 'file',
			content: `/media/${finalFilename}`,
			name: file.name,
			size: buffer.length
		};
	}
}

/**
 * Supprime physiquement du disque les fichiers correspondant aux items
 */
export async function deleteMediaFiles(
	mediaUrls: Array<CarouselItem | { type: string; content: string }> | null | undefined
) {
	if (!mediaUrls || mediaUrls.length === 0) return;

	await Promise.all(
		mediaUrls
			.filter(
				(item) =>
					item.type === 'image' ||
					item.type === 'video' ||
					item.type === 'file' ||
					item.type === 'audio'
			)
			.map(async (item) => {
				try {
					const filename = path.basename(item.content);
					if (!filename) return;
					const filePath = path.join(UPLOAD_DIR, filename);
					await fs.unlink(filePath);

					// Si c'est une vidéo, supprimer également le poster associé
					if (item.type === 'video') {
						const posterFilename = filename.replace(/\.(mp4|webm|mov|m4v)$/i, '_poster.webp');
						const posterPath = path.join(UPLOAD_DIR, posterFilename);
						await fs.unlink(posterPath).catch(() => {});
					}
				} catch (err) {
					if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
						console.error('Erreur suppression média:', item.content, err);
					}
				}
			})
	);
	invalidateStorageUsageCache();
}

/**
 * Calcule les médias présents dans `oldMediaUrls` mais absents de `newMediaUrls`
 */
export function diffRemovedMedia(
	oldMediaUrls: CarouselItem[] | null | undefined,
	newMediaUrls: CarouselItem[] | null | undefined
): CarouselItem[] {
	if (!oldMediaUrls || oldMediaUrls.length === 0) return [];

	const newContents = new Set(
		(newMediaUrls || [])
			.filter((item) => item.type === 'image' || item.type === 'video')
			.map((item) => item.content)
	);

	return oldMediaUrls.filter(
		(item) => (item.type === 'image' || item.type === 'video') && !newContents.has(item.content)
	);
}

/**
 * Retourne la taille en octets d'un fichier média sur le disque
 */
export async function getMediaFileSize(contentOrFilename: string): Promise<number> {
	try {
		const filename = path.basename(contentOrFilename);
		if (!filename) return 0;
		const filePath = path.join(UPLOAD_DIR, filename);
		const stats = await fs.stat(filePath);
		return stats.size;
	} catch {
		return 0;
	}
}

export { formatBytes } from '#lib/utils/format.ts';
