/**
 * @module server/accountMigration/archiveImport
 * @description Importation sécurisée d’une archive portable (.tar.gz) sur un compte utilisateur.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assetPacks,
	follows,
	instances,
	posts,
	stories,
	user as userTable,
	userAssetPacks
} from '#lib/server/db/schema/index.ts';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';
import type { AssetPackPayload } from '#lib/assets/types.ts';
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
import { syncPostTags } from '#lib/server/tags.ts';
import type { CarouselItem, PostType, PostVisibility } from '#lib/types/index.ts';
import {
	ALLOWED_MEDIA_EXTENSIONS,
	MAX_ARCHIVE_BYTES,
	VALID_POST_TYPES,
	VALID_VISIBILITIES,
	execFileAsync,
	validateTarArchiveSafety,
	type AccountArchiveManifest,
	type AccountImportOptions,
	type AccountImportReport,
	type ExportedAssetPackItem,
	type ExportedPostItem,
	type ExportedProfileData,
	type ExportedSocialGraph,
	type ExportedStoryItem
} from './archiveShared';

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
