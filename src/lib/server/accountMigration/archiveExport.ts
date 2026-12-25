/**
 * @module server/accountMigration/archiveExport
 * @description Exportation d’un compte utilisateur en archive portable (.tar.gz).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assetPacks,
	follows,
	posts,
	stories,
	user as userTable,
	userBlocks,
	userGroupMembers,
	userGroups
} from '#lib/server/db/schema/index.ts';
import { getAssetPackConfig, isAssetPackKind } from '#lib/assets/registry.ts';
import { getLocalInstanceDomain } from '#lib/server/federation/index.ts';
import { UPLOAD_DIR } from '#lib/server/media/config.ts';
import { getTagsForPosts } from '#lib/server/tags.ts';
import type { CarouselItem, PostType, PostVisibility } from '#lib/types/index.ts';
import {
	execFileAsync,
	extractLocalMediaFilename,
	formatCanonicalHandle,
	sha256Text,
	type AccountArchiveManifest,
	type AccountExportResult,
	type ExportedAssetPackItem,
	type ExportedPostItem,
	type ExportedProfileData,
	type ExportedSocialGraph,
	type ExportedStoryItem
} from './archiveShared';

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
