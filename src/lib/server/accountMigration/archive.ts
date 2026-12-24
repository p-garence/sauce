/**
 * @module server/accountMigration/archive
 * @description Export et import d'archive portable (.tar.gz) pour un compte utilisateur :
 * profil, publications, stories archivées, Asset Packs créés, médias physiques et graphe social.
 * Fonctionne 100 % hors-ligne même si la fédération est désactivée ou si l'instance est isolée/bannie.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assetPacks,
	follows,
	instances,
	posts,
	stories,
	user as userTable,
	userAssetPacks,
	userBlocks,
	userGroupMembers,
	userGroups
} from '#lib/server/db/schema/index.ts';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';
import type { AssetPackKind, AssetPackPayload } from '#lib/assets/types.ts';
import {
	getLocalInstanceDomain,
	normalizeInstanceDomain,
	resolveRemoteActorByHandle,
	sendFederatedFollowEvent
} from '#lib/server/federation/index.ts';
import { getUserMediaUsage } from '#lib/server/media/index.ts';
import { UPLOAD_DIR } from '#lib/server/media/config.ts';
import {
	assertInstanceStorageAvailable,
	invalidateStorageUsageCache
} from '#lib/server/media/instanceQuota.ts';
import { getTagsForPosts, syncPostTags } from '#lib/server/tags.ts';
import type { CarouselItem, PostType, PostVisibility } from '#lib/types/index.ts';

const execFileAsync = promisify(execFile);

const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024; // 512 Mo max par import
const MAX_ARCHIVE_ENTRIES = 5000;
const ALLOWED_MEDIA_EXTENSIONS = new Set([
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

const VALID_POST_TYPES = new Set<string>([
	'text',
	'image',
	'video',
	'carousel',
	'icon_set',
	'emoji_set'
]);
const VALID_VISIBILITIES = new Set<string>(['public', 'network', 'followers', 'group', 'private']);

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

function sha256Text(content: string): string {
	return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function extractLocalMediaFilename(url: string | null | undefined): string | null {
	if (!url || typeof url !== 'string') return null;
	const trimmed = url.trim();
	if (!trimmed.startsWith('/media/')) return null;
	const rawName = trimmed.slice('/media/'.length).split('?')[0];
	const base = path.basename(rawName);
	if (!base || base !== rawName || base.includes('..')) return null;
	return base;
}

function formatCanonicalHandle(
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
export async function exportUserAccountArchive(
	userId: string,
	fallbackOrigin?: string
): Promise<AccountExportResult> {
	const localDomain = getLocalInstanceDomain(fallbackOrigin);
	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, userId)
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	const [userPosts, userStories, userPacks, followingRows, groupRows, groupMemberRows, blockRows] =
		await Promise.all([
			db.query.posts.findMany({
				where: and(eq(posts.authorId, userId), isNull(posts.sourceDomain)),
				orderBy: (t, { asc }) => [asc(t.createdAt)]
			}),
			db.query.stories.findMany({
				where: eq(stories.authorId, userId),
				orderBy: (t, { asc }) => [asc(t.createdAt)]
			}),
			db.query.assetPacks.findMany({
				where: and(
					eq(assetPacks.ownerId, userId),
					eq(assetPacks.isDeletedByOwner, false),
					isNull(assetPacks.sourceDomain)
				),
				orderBy: (t, { asc }) => [asc(t.createdAt)]
			}),
			db
				.select({
					status: follows.status,
					username: userTable.username,
					isRemote: userTable.isRemote,
					homeDomain: userTable.homeDomain
				})
				.from(follows)
				.innerJoin(userTable, eq(follows.followingId, userTable.id))
				.where(eq(follows.followerId, userId)),
			db.select().from(userGroups).where(eq(userGroups.ownerId, userId)),
			db
				.select({
					groupId: userGroupMembers.groupId,
					username: userTable.username,
					isRemote: userTable.isRemote,
					homeDomain: userTable.homeDomain
				})
				.from(userGroupMembers)
				.innerJoin(userGroups, eq(userGroupMembers.groupId, userGroups.id))
				.innerJoin(userTable, eq(userGroupMembers.userId, userTable.id))
				.where(eq(userGroups.ownerId, userId)),
			db
				.select({
					username: userTable.username,
					isRemote: userTable.isRemote,
					homeDomain: userTable.homeDomain
				})
				.from(userBlocks)
				.innerJoin(userTable, eq(userBlocks.blockedId, userTable.id))
				.where(eq(userBlocks.blockerId, userId))
		]);

	const postIds = userPosts.map((p) => p.id);
	const tagsMap = postIds.length > 0 ? await getTagsForPosts(postIds) : {};

	const mediaFilenames = new Set<string>();
	const addMedia = (url: string | null | undefined) => {
		const name = extractLocalMediaFilename(url);
		if (name) mediaFilenames.add(name);
	};

	addMedia(currentUser.image);

	const exportedPosts: ExportedPostItem[] = userPosts.map((p) => {
		const carousel = (p.mediaUrls as CarouselItem[] | null) || null;
		if (carousel) {
			for (const item of carousel) {
				if (item.type === 'image' || item.type === 'video') {
					addMedia(item.content);
					addMedia(item.poster);
				}
			}
		}
		return {
			originId: p.id,
			postType: p.postType as PostType,
			content: p.content,
			mediaUrls: carousel,
			attachedPackOriginId: p.attachedPackId ?? null,
			visibility: p.visibility as PostVisibility,
			tags: tagsMap[p.id] || [],
			createdAt: p.createdAt.toISOString()
		};
	});

	const exportedStories: ExportedStoryItem[] = userStories.map((s) => {
		addMedia(s.mediaUrl);
		return {
			originId: s.id,
			mediaUrl: s.mediaUrl,
			mediaType: s.mediaType === 'video' ? 'video' : 'image',
			caption: s.caption,
			visibility: s.visibility as PostVisibility,
			isArchived: s.isArchived,
			expiresAt: s.expiresAt.toISOString(),
			createdAt: s.createdAt.toISOString()
		};
	});

	const exportedPacks: ExportedAssetPackItem[] = [];
	for (const pack of userPacks) {
		if (!isAssetPackKind(pack.kind)) continue;
		const cfg = getAssetPackConfig(pack.kind);
		for (const u of cfg.extractMediaUrls(pack.payload as never)) {
			addMedia(u);
		}
		exportedPacks.push({
			originId: pack.id,
			kind: pack.kind,
			name: pack.name,
			description: pack.description ?? null,
			payload: pack.payload,
			isPublished: pack.isPublished,
			createdAt: pack.createdAt.toISOString()
		});
	}

	const profileData: ExportedProfileData = {
		username: currentUser.username,
		name: currentUser.name,
		bio: currentUser.bio ?? null,
		avatarUrl: currentUser.image ?? null,
		profileVisibility: (currentUser.profileVisibility as Record<string, unknown> | null) ?? null,
		favoriteEmojiIds: Array.isArray(currentUser.favoriteEmojiIds)
			? (currentUser.favoriteEmojiIds as string[])
			: []
	};

	const membersByGroupId = new Map<string, string[]>();
	for (const m of groupMemberRows) {
		const handle = formatCanonicalHandle(m, localDomain);
		if (!handle) continue;
		const list = membersByGroupId.get(m.groupId) ?? [];
		list.push(handle);
		membersByGroupId.set(m.groupId, list);
	}

	const socialGraph: ExportedSocialGraph = {
		following: followingRows
			.map((row): { handle: string; status: string } | null => {
				const handle = formatCanonicalHandle(row, localDomain);
				return handle ? { handle, status: row.status } : null;
			})
			.filter((x): x is { handle: string; status: string } => Boolean(x)),
		groups: groupRows.map((g) => ({
			name: g.name,
			color: g.color,
			memberHandles: membersByGroupId.get(g.id) ?? []
		})),
		blockedHandles: blockRows
			.map((b) => formatCanonicalHandle(b, localDomain))
			.filter((h): h is string => Boolean(h))
	};

	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-account-export-'));
	const mediaOutDir = path.join(tmpDir, 'media');
	await fs.mkdir(mediaOutDir, { recursive: true });

	let copiedMediaCount = 0;
	for (const filename of mediaFilenames) {
		const srcPath = path.join(UPLOAD_DIR, filename);
		try {
			await fs.access(srcPath);
			await fs.copyFile(srcPath, path.join(mediaOutDir, filename));
			copiedMediaCount++;
		} catch {
			// Média absent sur disque : ignoré proprement
		}
	}

	const profileJson = JSON.stringify(profileData, null, 2);
	const postsJson = JSON.stringify(exportedPosts, null, 2);
	const storiesJson = JSON.stringify(exportedStories, null, 2);
	const packsJson = JSON.stringify(exportedPacks, null, 2);
	const socialJson = JSON.stringify(socialGraph, null, 2);

	const manifest: AccountArchiveManifest = {
		version: '1.0',
		createdAt: new Date().toISOString(),
		sourceDomain: localDomain,
		username: currentUser.username,
		counts: {
			posts: exportedPosts.length,
			stories: exportedStories.length,
			assetPacks: exportedPacks.length,
			following: socialGraph.following.length,
			groups: socialGraph.groups.length,
			mediaFiles: copiedMediaCount
		},
		checksums: {
			profileSha256: sha256Text(profileJson),
			postsSha256: sha256Text(postsJson),
			storiesSha256: sha256Text(storiesJson),
			assetPacksSha256: sha256Text(packsJson),
			socialGraphSha256: sha256Text(socialJson)
		}
	};

	await Promise.all([
		fs.writeFile(path.join(tmpDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8'),
		fs.writeFile(path.join(tmpDir, 'profile.json'), profileJson, 'utf8'),
		fs.writeFile(path.join(tmpDir, 'posts.json'), postsJson, 'utf8'),
		fs.writeFile(path.join(tmpDir, 'stories.json'), storiesJson, 'utf8'),
		fs.writeFile(path.join(tmpDir, 'asset_packs.json'), packsJson, 'utf8'),
		fs.writeFile(path.join(tmpDir, 'social_graph.json'), socialJson, 'utf8')
	]);

	const safeUser = currentUser.username.replace(/[^a-zA-Z0-9_-]/g, '_');
	const dateTag = new Date().toISOString().slice(0, 10);
	const filename = `sauce-account-${safeUser}-${dateTag}.tar.gz`;
	const archivePath = path.join(os.tmpdir(), `${crypto.randomUUID()}-${filename}`);

	await execFileAsync('tar', ['-czf', archivePath, '-C', tmpDir, '.']);
	await fs.rm(tmpDir, { recursive: true, force: true });

	return {
		archivePath,
		filename,
		manifest,
		cleanup: async () => {
			await fs.rm(archivePath, { force: true }).catch(() => {});
		}
	};
}

/**
 * Importe une archive portable `.tar.gz` dans le compte local de l'utilisateur courant.
 * Idempotent sur les publications et stories via `importedOriginKey`, respecte le quota disque
 * et ignore les abonnements vers les instances bannies sur cette instance.
 */
export async function importUserAccountArchive(
	userId: string,
	archiveBuffer: Buffer,
	options: AccountImportOptions = {},
	fallbackOrigin?: string
): Promise<AccountImportReport> {
	if (archiveBuffer.byteLength === 0 || archiveBuffer.byteLength > MAX_ARCHIVE_BYTES) {
		throw new Error('Archive vide ou supérieure à la taille maximale autorisée (512 Mo).');
	}

	const currentUser = await db.query.user.findFirst({
		where: eq(userTable.id, userId)
	});
	if (!currentUser || currentUser.isRemote || !currentUser.username) {
		throw new Error('Compte local introuvable.');
	}

	const localDomain = getLocalInstanceDomain(fallbackOrigin);
	const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-account-import-'));
	const archivePath = path.join(workDir, 'upload.tar.gz');
	const extractDir = path.join(workDir, 'extracted');
	const copiedTargetPaths: string[] = [];

	try {
		await fs.writeFile(archivePath, archiveBuffer);
		await validateTarArchiveSafety(archivePath);
		await fs.mkdir(extractDir, { recursive: true });
		await execFileAsync('tar', ['-xzf', archivePath, '-C', extractDir]);

		const readJson = async <T>(name: string, fallback: T): Promise<T> => {
			try {
				const raw = await fs.readFile(path.join(extractDir, name), 'utf8');
				return JSON.parse(raw) as T;
			} catch {
				return fallback;
			}
		};

		const manifest = await readJson<AccountArchiveManifest | null>('manifest.json', null);
		if (!manifest || manifest.version !== '1.0' || !manifest.sourceDomain) {
			throw new Error('Manifeste d’archive invalide ou version non prise en charge.');
		}

		const sourceDomain = normalizeInstanceDomain(manifest.sourceDomain) || manifest.sourceDomain;
		const profileData = await readJson<ExportedProfileData | null>('profile.json', null);
		const exportedPosts = await readJson<ExportedPostItem[]>('posts.json', []);
		const exportedStories = await readJson<ExportedStoryItem[]>('stories.json', []);
		const exportedPacks = await readJson<ExportedAssetPackItem[]>('asset_packs.json', []);
		const socialGraph = await readJson<ExportedSocialGraph>('social_graph.json', {
			following: [],
			groups: [],
			blockedHandles: []
		});

		// 1. Calcul du quota et copie sécurisée des médias physiques
		const mediaDir = path.join(extractDir, 'media');
		let mediaEntries: string[] = [];
		try {
			mediaEntries = await fs.readdir(mediaDir);
		} catch {
			mediaEntries = [];
		}

		let incomingMediaBytes = 0;
		const validMediaFiles: Array<{ name: string; srcPath: string; ext: string }> = [];
		for (const entry of mediaEntries) {
			const base = path.basename(entry);
			const ext = path.extname(base).toLowerCase();
			if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) continue;
			const srcPath = path.join(mediaDir, base);
			const stat = await fs.lstat(srcPath);
			if (!stat.isFile() || stat.isSymbolicLink()) continue;
			incomingMediaBytes += stat.size;
			validMediaFiles.push({ name: base, srcPath, ext });
		}

		const usage = await getUserMediaUsage(userId);
		if (usage.totalBytes + incomingMediaBytes > usage.quotaBytes) {
			throw new Error(
				'Quota de stockage insuffisant sur cette instance pour importer tous les médias de cette archive.'
			);
		}
		await assertInstanceStorageAvailable(incomingMediaBytes);

		await fs.mkdir(UPLOAD_DIR, { recursive: true });
		const mediaUrlMap = new Map<string, string>();
		for (const file of validMediaFiles) {
			const newName = `imp_${crypto.randomUUID()}${file.ext}`;
			const destPath = path.join(UPLOAD_DIR, newName);
			await fs.copyFile(file.srcPath, destPath);
			copiedTargetPaths.push(destPath);
			mediaUrlMap.set(`/media/${file.name}`, `/media/${newName}`);
		}
		if (copiedTargetPaths.length > 0) {
			invalidateStorageUsageCache();
		}

		const rewriteUrl = (url: string | null | undefined): string => {
			if (!url) return '';
			return mediaUrlMap.get(url.trim()) ?? url.trim();
		};

		// 2. Mise à jour optionnelle du profil
		let profileUpdated = false;
		if (options.importProfile !== false && profileData) {
			const updates: Partial<typeof userTable.$inferInsert> = {};
			if (profileData.name && profileData.name.trim().length >= 2) {
				updates.name = profileData.name.trim().slice(0, 80);
			}
			if (profileData.bio !== undefined) {
				updates.bio = profileData.bio ? profileData.bio.slice(0, 500) : null;
			}
			if (profileData.avatarUrl) {
				const mapped = rewriteUrl(profileData.avatarUrl);
				if (mapped.startsWith('/media/')) {
					updates.image = mapped;
				}
			}
			if (Object.keys(updates).length > 0) {
				await db.update(userTable).set(updates).where(eq(userTable.id, userId));
				profileUpdated = true;
			}
		}

		// 3. Import des Asset Packs créés
		let importedPacks = 0;
		const packIdMap = new Map<string, string>();
		if (options.importPacks !== false && Array.isArray(exportedPacks)) {
			for (const pack of exportedPacks) {
				if (!pack || !isAssetPackKind(pack.kind)) continue;
				const cfg = getAssetPackConfig(pack.kind);
				const validated = cfg.validatePayload(pack.payload);
				const rewritten = cfg.rewriteMediaUrls(validated as never, (u) => rewriteUrl(u));
				if (cfg.countItems(rewritten as never) === 0) continue;

				const [inserted] = await db
					.insert(assetPacks)
					.values({
						kind: pack.kind,
						ownerId: userId,
						name: (pack.name || 'Pack importé').trim().slice(0, 50),
						description: pack.description ? pack.description.trim().slice(0, 300) : null,
						payload: rewritten as AssetPackPayload,
						isPublished: Boolean(pack.isPublished)
					})
					.returning({ id: assetPacks.id });

				if (inserted) {
					packIdMap.set(pack.originId, inserted.id);
					await db
						.insert(userAssetPacks)
						.values({
							userId,
							packId: inserted.id,
							isSaved: true,
							isActive: false,
							savedAt: new Date()
						})
						.onConflictDoNothing();
					importedPacks++;
				}
			}
		}

		// 4. Import idempotent des publications (avec dates d'origine et tags)
		let importedPosts = 0;
		let skippedDuplicatePosts = 0;
		if (options.importPosts !== false && Array.isArray(exportedPosts)) {
			for (const post of exportedPosts) {
				if (!post?.originId) continue;
				const originKey = `${sourceDomain}:${post.originId}`.slice(0, 255);
				const existing = await db.query.posts.findFirst({
					where: and(eq(posts.authorId, userId), eq(posts.importedOriginKey, originKey)),
					columns: { id: true }
				});
				if (existing) {
					skippedDuplicatePosts++;
					continue;
				}

				const rewrittenCarousel: CarouselItem[] | null = Array.isArray(post.mediaUrls)
					? post.mediaUrls.map((item) =>
							item.type === 'image' || item.type === 'video'
								? {
										...item,
										content: rewriteUrl(item.content),
										poster: item.poster ? rewriteUrl(item.poster) : undefined
									}
								: item
						)
					: null;

				const postType: PostType = VALID_POST_TYPES.has(post.postType)
					? (post.postType as PostType)
					: 'text';
				const visibility: PostVisibility = VALID_VISIBILITIES.has(post.visibility)
					? (post.visibility as PostVisibility)
					: 'private';
				const attachedPackId = post.attachedPackOriginId
					? (packIdMap.get(post.attachedPackOriginId) ?? null)
					: null;
				const createdDate = new Date(post.createdAt);

				const [created] = await db
					.insert(posts)
					.values({
						authorId: userId,
						postType,
						content: post.content ?? null,
						mediaUrls: rewrittenCarousel,
						attachedPackId,
						visibility: visibility === 'group' ? 'followers' : visibility,
						isFederated: visibility === 'public',
						importedOriginKey: originKey,
						createdAt: Number.isNaN(createdDate.getTime()) ? new Date() : createdDate
					})
					.returning({ id: posts.id });

				if (created) {
					if (Array.isArray(post.tags) && post.tags.length > 0) {
						await syncPostTags(created.id, post.tags);
					}
					importedPosts++;
				}
			}
		}

		// 5. Import idempotent des stories archivées
		let importedStories = 0;
		let skippedDuplicateStories = 0;
		if (options.importStories !== false && Array.isArray(exportedStories)) {
			for (const story of exportedStories) {
				if (!story?.originId || !story.mediaUrl) continue;
				const originKey = `${sourceDomain}:${story.originId}`.slice(0, 255);
				const existing = await db.query.stories.findFirst({
					where: and(eq(stories.authorId, userId), eq(stories.importedOriginKey, originKey)),
					columns: { id: true }
				});
				if (existing) {
					skippedDuplicateStories++;
					continue;
				}

				const rewrittenMedia = rewriteUrl(story.mediaUrl);
				if (!rewrittenMedia) continue;

				const visibility: PostVisibility = VALID_VISIBILITIES.has(story.visibility)
					? (story.visibility as PostVisibility)
					: 'private';
				const createdDate = new Date(story.createdAt);
				const expiresDate = new Date(story.expiresAt);

				await db.insert(stories).values({
					authorId: userId,
					mediaUrl: rewrittenMedia,
					mediaType: story.mediaType === 'video' ? 'video' : 'image',
					caption: story.caption ?? null,
					visibility: visibility === 'group' ? 'followers' : visibility,
					isArchived: true,
					importedOriginKey: originKey,
					createdAt: Number.isNaN(createdDate.getTime()) ? new Date() : createdDate,
					expiresAt: Number.isNaN(expiresDate.getTime()) ? new Date() : expiresDate
				});
				importedStories++;
			}
		}

		// 6. Restauration des abonnements sortants (en ignorant strictement les instances bannies sur B)
		let restoredFollows = 0;
		let skippedBannedFollows = 0;
		let failedFollows = 0;
		const bannedDomainsSkippedSet = new Set<string>();

		if (options.importFollowing !== false && Array.isArray(socialGraph.following)) {
			const bannedInstances = await db
				.select({ domain: instances.domain })
				.from(instances)
				.where(eq(instances.trustLevel, 'banned'));
			const bannedDomainSet = new Set(bannedInstances.map((i) => i.domain.toLowerCase()));

			for (const item of socialGraph.following) {
				if (!item?.handle || !item.handle.includes('@')) continue;
				const [rawTargetUser, rawTargetDomain] = item.handle.toLowerCase().split('@');
				const targetDomain = normalizeInstanceDomain(rawTargetDomain);
				if (!rawTargetUser || !targetDomain) continue;

				if (targetDomain === localDomain.toLowerCase()) {
					// Compte local sur cette instance
					const localTarget = await db.query.user.findFirst({
						where: and(
							eq(userTable.isRemote, false),
							sql`lower(${userTable.username}) = ${rawTargetUser}`
						),
						columns: { id: true, profileVisibility: true }
					});
					if (!localTarget || localTarget.id === userId) continue;
					const requireReq = Boolean(
						(localTarget.profileVisibility as { requireFollowRequest?: boolean } | null)
							?.requireFollowRequest
					);
					await db
						.insert(follows)
						.values({
							followerId: userId,
							followingId: localTarget.id,
							status: requireReq ? 'pending' : 'accepted'
						})
						.onConflictDoNothing();
					restoredFollows++;
					continue;
				}

				if (bannedDomainSet.has(targetDomain)) {
					skippedBannedFollows++;
					bannedDomainsSkippedSet.add(targetDomain);
					continue;
				}

				// Abonnement distant (non bloquant en cas d'instance temporairement hors-ligne)
				try {
					const resolved = await resolveRemoteActorByHandle(`${rawTargetUser}@${targetDomain}`, {
						fallbackOrigin
					});
					if (!resolved) {
						failedFollows++;
						continue;
					}
					await db
						.insert(follows)
						.values({
							followerId: userId,
							followingId: resolved.id,
							status: 'pending'
						})
						.onConflictDoNothing();
					await sendFederatedFollowEvent({
						followerId: userId,
						targetId: resolved.id,
						action: 'follow'
					});
					restoredFollows++;
				} catch {
					failedFollows++;
				}
			}
		}

		// Recalcul propre du compteur followingCount local
		const countRows = await db
			.select({ count: sql<number>`count(*)::int` })
			.from(follows)
			.where(and(eq(follows.followerId, userId), eq(follows.status, 'accepted')));
		await db
			.update(userTable)
			.set({ followingCount: countRows[0]?.count ?? 0 })
			.where(eq(userTable.id, userId));

		return {
			sourceDomain,
			sourceUsername: manifest.username,
			profileUpdated,
			importedPosts,
			skippedDuplicatePosts,
			importedStories,
			skippedDuplicateStories,
			importedPacks,
			importedMediaFiles: validMediaFiles.length,
			restoredFollows,
			skippedBannedFollows,
			bannedDomainsSkipped: Array.from(bannedDomainsSkippedSet),
			failedFollows
		};
	} catch (err) {
		// Rollback des fichiers médias copiés en cas d'échec global
		await Promise.all(copiedTargetPaths.map((p) => fs.rm(p, { force: true }).catch(() => {})));
		throw err;
	} finally {
		await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
	}
}
