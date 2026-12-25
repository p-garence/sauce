/**
 * @module server/accountMigration/archiveShared
 * @description Types, constantes et utilitaires de sécurité partagés pour les archives portables (.tar.gz).
 */

import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AssetPackKind, AssetPackPayload } from '#lib/assets/types.ts';
import type { CarouselItem, PostType, PostVisibility } from '#lib/types/index.ts';

export const execFileAsync = promisify(execFile);

export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024; // 512 Mo max par import
const MAX_ARCHIVE_ENTRIES = 5000;
export const ALLOWED_MEDIA_EXTENSIONS = new Set([
	'.webp',
	'.png',
	'.jpg',
	'.jpeg',
	'.gif',
	'.svg',
	'.mp4',
	'.webm',
	'.mov',
	'.woff2',
	'.ttf',
	'.otf'
]);

export const VALID_POST_TYPES = new Set<string>([
	'text',
	'image',
	'video',
	'carousel',
	'icon_set',
	'emoji_set'
]);
export const VALID_VISIBILITIES = new Set<string>([
	'public',
	'network',
	'followers',
	'group',
	'private'
]);

export interface AccountArchiveManifest {
	version: '1.0';
	createdAt: string;
	sourceDomain: string;
	username: string;
	counts: {
		posts: number;
		stories: number;
		assetPacks: number;
		following: number;
		groups: number;
		mediaFiles: number;
	};
	checksums: {
		profileSha256: string;
		postsSha256: string;
		storiesSha256: string;
		assetPacksSha256: string;
		socialGraphSha256: string;
	};
}

export interface ExportedProfileData {
	username: string;
	name: string;
	bio: string | null;
	avatarUrl: string | null;
	profileVisibility: Record<string, unknown> | null;
	favoriteEmojiIds: string[];
}

export interface ExportedPostItem {
	originId: string;
	postType: PostType;
	content: string | null;
	mediaUrls: CarouselItem[] | null;
	attachedPackOriginId: string | null;
	visibility: PostVisibility;
	tags: string[];
	createdAt: string;
}

export interface ExportedStoryItem {
	originId: string;
	mediaUrl: string;
	mediaType: 'image' | 'video';
	caption: string | null;
	visibility: PostVisibility;
	isArchived: boolean;
	expiresAt: string;
	createdAt: string;
}

export interface ExportedAssetPackItem {
	originId: string;
	kind: AssetPackKind;
	name: string;
	description: string | null;
	payload: AssetPackPayload;
	isPublished: boolean;
	createdAt: string;
}

export interface ExportedSocialGraph {
	following: Array<{ handle: string; status: string }>;
	groups: Array<{ name: string; color: string; memberHandles: string[] }>;
	blockedHandles: string[];
}

export interface AccountExportResult {
	archivePath: string;
	filename: string;
	manifest: AccountArchiveManifest;
	cleanup: () => Promise<void>;
}

export interface AccountImportOptions {
	importProfile?: boolean;
	importPosts?: boolean;
	importStories?: boolean;
	importPacks?: boolean;
	importFollowing?: boolean;
}

export interface AccountImportReport {
	sourceDomain: string;
	sourceUsername: string;
	profileUpdated: boolean;
	importedPosts: number;
	skippedDuplicatePosts: number;
	importedStories: number;
	skippedDuplicateStories: number;
	importedPacks: number;
	importedMediaFiles: number;
	restoredFollows: number;
	skippedBannedFollows: number;
	bannedDomainsSkipped: string[];
	failedFollows: number;
}

export function sha256Text(content: string): string {
	return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export function extractLocalMediaFilename(url: string | null | undefined): string | null {
	if (!url || typeof url !== 'string') return null;
	const trimmed = url.trim();
	if (!trimmed.startsWith('/media/')) return null;
	const rawName = trimmed.slice('/media/'.length).split('?')[0];
	const base = path.basename(rawName);
	if (!base || base !== rawName || base.includes('..')) return null;
	return base;
}

export function formatCanonicalHandle(
	u: { username: string | null; isRemote: boolean; homeDomain: string | null },
	localDomain: string
): string | null {
	if (!u.username) return null;
	if (u.isRemote) {
		return u.username.includes('@')
			? u.username.toLowerCase()
			: u.homeDomain
				? `${u.username.toLowerCase()}@${u.homeDomain.toLowerCase()}`
				: null;
	}
	return `${u.username.toLowerCase()}@${localDomain.toLowerCase()}`;
}

/**
 * Inspecte les entrées d'une archive .tar.gz avant extraction pour bloquer toute attaque
 * Path Traversal (ZipSlip), lien symbolique/dur ou bombe d'archive.
 */
export async function validateTarArchiveSafety(archivePath: string): Promise<string[]> {
	const [{ stdout: verboseOut }, { stdout: listOut }] = await Promise.all([
		execFileAsync('tar', ['-tzvf', archivePath], { maxBuffer: 10 * 1024 * 1024 }),
		execFileAsync('tar', ['-tzf', archivePath], { maxBuffer: 10 * 1024 * 1024 })
	]);

	const verboseLines = verboseOut
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean);
	const rawPaths = listOut
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean);

	if (rawPaths.length === 0) {
		throw new Error('Archive vide ou invalide.');
	}
	if (rawPaths.length > MAX_ARCHIVE_ENTRIES) {
		throw new Error(
			`Archive trop volumineuse (${rawPaths.length} entrées max ${MAX_ARCHIVE_ENTRIES}).`
		);
	}

	for (const line of verboseLines) {
		const modeChar = line[0];
		if (modeChar === 'l' || modeChar === 'h' || modeChar === 'c' || modeChar === 'b') {
			throw new Error("L'archive contient des liens symboliques ou fichiers spéciaux interdits.");
		}
	}

	const entries: string[] = [];
	for (const rawEntryPath of rawPaths) {
		const normalized = path.posix.normalize(rawEntryPath);
		if (
			rawEntryPath.startsWith('/') ||
			normalized.startsWith('..') ||
			normalized.includes('/../')
		) {
			throw new Error(`Chemin non sécurisé détecté dans l'archive : ${rawEntryPath}`);
		}
		entries.push(normalized);
	}

	return entries;
}

/**
 * Exporte l'intégralité des données personnelles d'un utilisateur dans une archive `.tar.gz` portable.
 */
