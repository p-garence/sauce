/**
 * @module server/federation/storyDelivery
 * @description Livraison fédérée des stories (`StoryUpsert`, `StoryDelete`, `StoryLike`)
 * et propagation des likes d'Asset Packs (`AssetPackLike`) en réutilisant l'outbox et les helpers existants.
 */

import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assetPacks,
	federatedStoryRecipients,
	stories,
	storyLikes,
	user as userTable,
	userAssetPacks
} from '#lib/server/db/schema/index.ts';
import { sendNotification } from '#lib/server/notifications.ts';
import type { PostVisibility } from '#lib/types/index.ts';
import {
	ensureRemoteUser,
	getLocalActorCard,
	parseAndValidateRemoteActorCard
} from './actorResolver';
import { getFederationCacheConfig } from './cacheConfig';
import { getLocalInstanceDomain } from './identity';
import { registerInboxHandler, type InboxHandlerContext } from './inbox';
import { buildFederationMediaProxyUrl, normalizeInstanceDomain } from './network';
import { enqueueFederationEvent } from './outbox';
import {
	getDistinctRemoteFollowerDomains,
	getDistinctRemoteGroupMemberDomainsForOwner,
	getRemoteGroupRecipientsByDomain
} from './postDelivery';

const FEDERATABLE_STORY_VISIBILITIES = new Set<string>(['public', 'followers', 'group']);

/**
 * Diffuse une story active (`public` ou `followers`) aux instances ayant des abonnés acceptés de l'auteur.
 */
export async function deliverStoryUpsertToRemoteFollowers(storyId: string): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const story = await db.query.stories.findFirst({
		where: eq(stories.id, storyId),
		with: {
			author: {
				columns: { id: true, username: true, isRemote: true, isBanned: true }
			}
		}
	});

	if (
		!story ||
		story.sourceDomain ||
		!story.author ||
		!story.author.username ||
		story.author.isRemote ||
		story.author.isBanned
	) {
		return 0;
	}

	if (!FEDERATABLE_STORY_VISIBILITIES.has(story.visibility)) {
		return 0;
	}

	if (story.expiresAt <= new Date()) {
		return 0;
	}

	const authorCard = await getLocalActorCard(story.author.username);
	if (!authorCard) return 0;

	const localDomain = getLocalInstanceDomain();
	const baseStoryPayload = {
		remoteStoryId: story.id,
		sourceDomain: localDomain,
		mediaUrl: story.mediaUrl,
		mediaType: story.mediaType,
		caption: story.caption,
		visibility: story.visibility,
		expiresAt: story.expiresAt.toISOString(),
		createdAt: story.createdAt.toISOString()
	};

	if (story.visibility === 'group') {
		if (!story.groupId) return 0;
		const recipientsByDomain = await getRemoteGroupRecipientsByDomain(story.groupId);
		if (recipientsByDomain.size === 0) return 0;

		await Promise.all(
			Array.from(recipientsByDomain.entries()).map(([targetDomain, recipientUsernames]) =>
				enqueueFederationEvent({
					targetDomain,
					eventType: 'StoryUpsert',
					payload: {
						author: authorCard,
						story: {
							...baseStoryPayload,
							recipientUsernames
						}
					}
				})
			)
		);

		return recipientsByDomain.size;
	}

	const targetDomains = await getDistinctRemoteFollowerDomains(story.authorId);
	if (targetDomains.length === 0) return 0;

	const payload = {
		author: authorCard,
		story: baseStoryPayload
	};

	await Promise.all(
		targetDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'StoryUpsert',
				payload
			})
		)
	);

	return targetDomains.length;
}

/**
 * Diffuse la suppression d'une story (ou son passage en visibilité non fédérable) aux instances abonnées.
 */
export async function deliverStoryDeleteToRemoteFollowers(params: {
	storyId: string;
	authorId: string;
	extraTargetDomains?: string[];
}): Promise<number> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return 0;

	const [followerDomains, groupDomains] = await Promise.all([
		getDistinctRemoteFollowerDomains(params.authorId),
		getDistinctRemoteGroupMemberDomainsForOwner(params.authorId)
	]);
	const targetDomains = Array.from(
		new Set([...followerDomains, ...groupDomains, ...(params.extraTargetDomains ?? [])])
	);
	if (targetDomains.length === 0) return 0;

	const localDomain = getLocalInstanceDomain();
	await Promise.all(
		targetDomains.map((targetDomain) =>
			enqueueFederationEvent({
				targetDomain,
				eventType: 'StoryDelete',
				payload: {
					remoteStoryId: params.storyId,
					sourceDomain: localDomain
				}
			})
		)
	);

	return targetDomains.length;
}

/**
 * Propage un like/unlike local sur une story distante vers son instance d'origine.
 */
export async function sendFederatedStoryLikeEvent(params: {
	storyId: string;
	actorUserId: string;
	liked: boolean;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [story, actor] = await Promise.all([
		db.query.stories.findFirst({
			where: eq(stories.id, params.storyId),
			columns: { id: true, sourceDomain: true, remoteStoryId: true }
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.actorUserId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (!story?.sourceDomain || !story.remoteStoryId || !actor || actor.isRemote || !actor.username) {
		return false;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return false;

	await enqueueFederationEvent({
		targetDomain: story.sourceDomain,
		eventType: 'StoryLike',
		payload: {
			actor: actorCard,
			remoteStoryId: story.remoteStoryId,
			liked: params.liked
		}
	});
	return true;
}

/**
 * Propage un like/unlike local sur un Asset Pack distant vers son instance d'origine (`AssetPackLike`).
 */
export async function sendFederatedAssetPackLikeEvent(params: {
	packId: string;
	actorUserId: string;
	liked: boolean;
}): Promise<boolean> {
	const config = await getFederationCacheConfig();
	if (!config.enabled) return false;

	const [pack, actor] = await Promise.all([
		db.query.assetPacks.findFirst({
			where: eq(assetPacks.id, params.packId),
			columns: { id: true, sourceDomain: true, remotePackId: true }
		}),
		db.query.user.findFirst({
			where: eq(userTable.id, params.actorUserId),
			columns: { id: true, username: true, isRemote: true }
		})
	]);

	if (!pack?.sourceDomain || !pack.remotePackId || !actor || actor.isRemote || !actor.username) {
		return false;
	}

	const actorCard = await getLocalActorCard(actor.username);
	if (!actorCard) return false;

	await enqueueFederationEvent({
		targetDomain: pack.sourceDomain,
		eventType: 'AssetPackLike',
		payload: {
			actor: actorCard,
			remotePackId: pack.remotePackId,
			liked: params.liked
		}
	});
	return true;
}

async function handleIncomingStoryUpsert(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const authorCard = parseAndValidateRemoteActorCard(payload.author, ctx.sourceDomain);
	const rawStory =
		payload.story && typeof payload.story === 'object'
			? (payload.story as Record<string, unknown>)
			: null;
	if (!authorCard || !rawStory) {
		throw new Error('Payload StoryUpsert incomplet ou auteur invalide.');
	}

	const storyDomain =
		typeof rawStory.sourceDomain === 'string' ? normalizeInstanceDomain(rawStory.sourceDomain) : '';
	if (storyDomain !== ctx.sourceDomain) {
		throw new Error('Domaine incohérent dans StoryUpsert (anti-spoofing).');
	}

	const remoteStoryId =
		typeof rawStory.remoteStoryId === 'string' ? rawStory.remoteStoryId.trim() : '';
	const rawMediaUrl = typeof rawStory.mediaUrl === 'string' ? rawStory.mediaUrl.trim() : '';
	if (!remoteStoryId || !rawMediaUrl) {
		throw new Error('remoteStoryId ou mediaUrl manquant dans StoryUpsert.');
	}

	const expiresAt =
		typeof rawStory.expiresAt === 'string' ? new Date(rawStory.expiresAt) : new Date(0);
	if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
		return; // Story déjà expirée : ne jamais importer une story archivée distante
	}

	const createdAt =
		typeof rawStory.createdAt === 'string' ? new Date(rawStory.createdAt) : new Date();
	const remoteAuthor = await ensureRemoteUser(authorCard);
	const proxiedMediaUrl =
		buildFederationMediaProxyUrl(ctx.sourceDomain, rawMediaUrl) ?? rawMediaUrl;
	const mediaType = rawStory.mediaType === 'video' ? 'video' : 'image';
	const caption = typeof rawStory.caption === 'string' ? rawStory.caption : null;
	const visibility: PostVisibility =
		rawStory.visibility === 'group'
			? 'group'
			: rawStory.visibility === 'followers'
				? 'followers'
				: 'public';

	let resolvedGroupRecipientIds: string[] = [];
	if (visibility === 'group') {
		const rawRecipients = Array.isArray(rawStory.recipientUsernames)
			? rawStory.recipientUsernames
					.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
					.map((u) => u.trim().toLowerCase())
			: [];
		const uniqueRecipients = Array.from(new Set(rawRecipients));

		if (uniqueRecipients.length > 0) {
			const localUsers = await db
				.select({ id: userTable.id })
				.from(userTable)
				.where(
					and(
						eq(userTable.isRemote, false),
						inArray(sql`lower(${userTable.username})`, uniqueRecipients)
					)
				);
			resolvedGroupRecipientIds = localUsers.map((u) => u.id);
		}

		if (resolvedGroupRecipientIds.length === 0) {
			await db
				.delete(stories)
				.where(
					and(eq(stories.sourceDomain, ctx.sourceDomain), eq(stories.remoteStoryId, remoteStoryId))
				);
			return;
		}
	}

	const [upserted] = await db
		.insert(stories)
		.values({
			authorId: remoteAuthor.id,
			mediaUrl: proxiedMediaUrl,
			mediaType,
			caption,
			visibility,
			isArchived: false, // Purgée automatiquement à expiration par cleanupExpiredStories
			sourceDomain: ctx.sourceDomain,
			remoteStoryId,
			expiresAt,
			createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt
		})
		.onConflictDoUpdate({
			target: [stories.sourceDomain, stories.remoteStoryId],
			set: {
				mediaUrl: proxiedMediaUrl,
				mediaType,
				caption,
				visibility,
				expiresAt
			}
		})
		.returning({ id: stories.id });

	if (!upserted) return;

	if (visibility === 'group') {
		await db.transaction(async (tx) => {
			await tx
				.delete(federatedStoryRecipients)
				.where(eq(federatedStoryRecipients.storyId, upserted.id));
			await tx
				.insert(federatedStoryRecipients)
				.values(resolvedGroupRecipientIds.map((userId) => ({ storyId: upserted.id, userId })))
				.onConflictDoNothing();
		});
	} else {
		await db
			.delete(federatedStoryRecipients)
			.where(eq(federatedStoryRecipients.storyId, upserted.id));
	}
}

async function handleIncomingStoryDelete(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const remoteStoryId =
		typeof payload.remoteStoryId === 'string' ? payload.remoteStoryId.trim() : '';
	if (!remoteStoryId) {
		throw new Error('remoteStoryId manquant dans StoryDelete.');
	}

	await db
		.delete(stories)
		.where(
			and(eq(stories.sourceDomain, ctx.sourceDomain), eq(stories.remoteStoryId, remoteStoryId))
		);
}

async function handleIncomingStoryLike(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actorCard = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const remoteStoryId =
		typeof payload.remoteStoryId === 'string' ? payload.remoteStoryId.trim() : '';
	const liked = Boolean(payload.liked);

	if (!actorCard || !remoteStoryId) {
		throw new Error('Payload StoryLike incomplet.');
	}

	const localStory = await db.query.stories.findFirst({
		where: eq(stories.id, remoteStoryId),
		columns: { id: true, authorId: true, sourceDomain: true }
	});
	if (!localStory || localStory.sourceDomain) return;

	const remoteActor = await ensureRemoteUser(actorCard);

	if (liked) {
		const inserted = await db
			.insert(storyLikes)
			.values({ storyId: localStory.id, userId: remoteActor.id })
			.onConflictDoNothing()
			.returning();
		if (inserted.length > 0) {
			await db
				.update(stories)
				.set({ likesCount: sql`${stories.likesCount} + 1` })
				.where(eq(stories.id, localStory.id));

			if (localStory.authorId !== remoteActor.id) {
				await sendNotification({
					recipientId: localStory.authorId,
					actorId: remoteActor.id,
					type: 'like',
					entityId: localStory.id,
					content: 'a aimé votre story'
				}).catch(() => {});
			}
		}
	} else {
		const deleted = await db
			.delete(storyLikes)
			.where(and(eq(storyLikes.storyId, localStory.id), eq(storyLikes.userId, remoteActor.id)))
			.returning();
		if (deleted.length > 0) {
			await db
				.update(stories)
				.set({ likesCount: sql`GREATEST(0, ${stories.likesCount} - 1)` })
				.where(eq(stories.id, localStory.id));
		}
	}
}

async function handleIncomingAssetPackLike(
	payload: Record<string, unknown>,
	ctx: InboxHandlerContext
): Promise<void> {
	const actorCard = parseAndValidateRemoteActorCard(payload.actor, ctx.sourceDomain);
	const remotePackId = typeof payload.remotePackId === 'string' ? payload.remotePackId.trim() : '';
	const liked = Boolean(payload.liked);

	if (!actorCard || !remotePackId) {
		throw new Error('Payload AssetPackLike incomplet.');
	}

	const localPack = await db.query.assetPacks.findFirst({
		where: eq(assetPacks.id, remotePackId),
		columns: { id: true, sourceDomain: true, isDeletedByOwner: true }
	});
	if (!localPack || localPack.sourceDomain || localPack.isDeletedByOwner) return;

	const remoteActor = await ensureRemoteUser(actorCard);

	await db.transaction(async (tx) => {
		const existing = await tx.query.userAssetPacks.findFirst({
			where: and(eq(userAssetPacks.userId, remoteActor.id), eq(userAssetPacks.packId, localPack.id))
		});
		const wasLiked = Boolean(existing?.isLiked);
		if (wasLiked === liked) return;

		await tx
			.insert(userAssetPacks)
			.values({
				userId: remoteActor.id,
				packId: localPack.id,
				isLiked: liked
			})
			.onConflictDoUpdate({
				target: [userAssetPacks.userId, userAssetPacks.packId],
				set: { isLiked: liked, updatedAt: new Date() }
			});

		const delta = liked ? 1 : -1;
		await tx
			.update(assetPacks)
			.set({ likesCount: sql`GREATEST(0, ${assetPacks.likesCount} + ${delta})` })
			.where(eq(assetPacks.id, localPack.id));
	});
}

/**
 * Enregistre les handlers inbox pour les stories fédérées et les likes d'Asset Packs.
 */
export function registerFederationStoryAndPackHandlers(): void {
	registerInboxHandler('StoryUpsert', handleIncomingStoryUpsert);
	registerInboxHandler('StoryDelete', handleIncomingStoryDelete);
	registerInboxHandler('StoryLike', handleIncomingStoryLike);
	registerInboxHandler('AssetPackLike', handleIncomingAssetPackLike);
}
