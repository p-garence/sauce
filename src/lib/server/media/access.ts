/**
 * @module server/media/access
 * @description Contrôle d'accès et politiques de visibilité pour les fichiers multimédias stockés.
 */

import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import {
	posts,
	stories,
	messages,
	chatParticipants,
	follows,
	userGroupMembers,
	user as userTable,
	assetPacks,
	userAssetPacks,
	postDrafts
} from '#lib/server/db/schema/index.ts';
import { sql, eq, and, or, inArray } from 'drizzle-orm';
import { canSeePostSql, canSeeStorySql } from '#lib/server/permissions/index.ts';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';

/**
 * Résultat du contrôle d'accès à un fichier média.
 */
export interface MediaAccessResult {
	/** Indique si le fichier peut recevoir des en-têtes de cache public immuable (1 an). */
	isPublicImmutable: boolean;
}

async function authorHasAcceptedRemoteFollowerOnDomain(
	authorId: string,
	remoteDomain: string
): Promise<boolean> {
	const [rel] = await db
		.select({ followerId: follows.followerId })
		.from(follows)
		.innerJoin(userTable, eq(follows.followerId, userTable.id))
		.where(
			and(
				eq(follows.followingId, authorId),
				eq(follows.status, 'accepted'),
				eq(userTable.isRemote, true),
				eq(userTable.homeDomain, remoteDomain)
			)
		)
		.limit(1);
	return Boolean(rel);
}

async function groupHasRemoteMemberOnDomain(
	groupId: string,
	remoteDomain: string
): Promise<boolean> {
	const [rel] = await db
		.select({ userId: userGroupMembers.userId })
		.from(userGroupMembers)
		.innerJoin(userTable, eq(userGroupMembers.userId, userTable.id))
		.where(
			and(
				eq(userGroupMembers.groupId, groupId),
				eq(userTable.isRemote, true),
				eq(userTable.homeDomain, remoteDomain)
			)
		)
		.limit(1);
	return Boolean(rel);
}

async function chatHasRemoteParticipantOnDomain(
	chatId: string,
	remoteDomain: string
): Promise<boolean> {
	const [rel] = await db
		.select({ userId: chatParticipants.userId })
		.from(chatParticipants)
		.innerJoin(userTable, eq(chatParticipants.userId, userTable.id))
		.where(
			and(
				eq(chatParticipants.chatId, chatId),
				eq(userTable.isRemote, true),
				eq(userTable.homeDomain, remoteDomain)
			)
		)
		.limit(1);
	return Boolean(rel);
}

/**
 * Vérifie si un utilisateur (ou visiteur anonyme / instance fédérée signée) est autorisé à accéder à un fichier média.
 * Lève une exception HttpError (401 si non authentifié alors que requis, 403 si interdit).
 */
export async function canAccessMediaFile(
	filename: string,
	viewerId: string | null,
	fileMtimeMs: number,
	options?: { federatedRequesterDomain?: string | null }
): Promise<MediaAccessResult> {
	const settings = await getInstanceSettings();
	const isPublicInstance = settings.privacySettings.isPublicInstance !== false;

	if (!isPublicInstance && !viewerId) {
		throw error(401, 'Non autorisé. Cette instance est privée.');
	}

	const federatedDomain = options?.federatedRequesterDomain ?? null;
	const mediaUrl = `/media/${filename}`;
	let isRestrictedFederatedAccess = false;

	// A0. Vérification rapide pour les avatars d'utilisateurs
	const [userWithAvatar] = await db
		.select({ id: userTable.id, profileVisibility: userTable.profileVisibility })
		.from(userTable)
		.where(eq(userTable.image, mediaUrl))
		.limit(1);
	const isAvatar = Boolean(userWithAvatar);
	if (isAvatar && !viewerId && userWithAvatar?.profileVisibility?.isPublicProfile === false) {
		const allowedViaFederation =
			Boolean(federatedDomain) &&
			(await authorHasAcceptedRemoteFollowerOnDomain(userWithAvatar.id, federatedDomain!));
		if (!allowedViaFederation) {
			throw error(403, 'Accès interdit. Ce profil est privé.');
		}
		isRestrictedFederatedAccess = true;
	}

	let isChatAttachment = false;
	let isPublicPost = false;
	let isPublicStory = false;
	let isPublicAsset = false;

	if (!isAvatar) {
		// A. Vérification pour les pièces jointes de messages de chat (privées aux participants)
		const chatMsg = await db.query.messages.findFirst({
			where: eq(messages.mediaUrl, mediaUrl),
			columns: { chatId: true, senderId: true }
		});

		if (chatMsg) {
			isChatAttachment = true;
			const allowedViaFederation =
				Boolean(federatedDomain) &&
				(await chatHasRemoteParticipantOnDomain(chatMsg.chatId, federatedDomain!));

			if (allowedViaFederation) {
				isRestrictedFederatedAccess = true;
			} else {
				if (!viewerId) {
					throw error(401, 'Non autorisé. Vous devez être connecté pour accéder à ce fichier.');
				}
				const isParticipant = await db.query.chatParticipants.findFirst({
					where: and(
						eq(chatParticipants.chatId, chatMsg.chatId),
						eq(chatParticipants.userId, viewerId)
					)
				});
				if (!isParticipant) {
					throw error(403, 'Accès interdit. Vous ne participez pas à cette discussion.');
				}
			}
		}

		// B. Vérification pour les publications (recherche indexée JSONB GIN)
		const baseVideoUrl = mediaUrl.endsWith('_poster.webp')
			? mediaUrl.replace('_poster.webp', '.mp4')
			: null;

		const targetJson = JSON.stringify([{ content: mediaUrl }]);
		const targetPosterJson = JSON.stringify([{ poster: mediaUrl }]);
		const targetBaseVideoJson = baseVideoUrl ? JSON.stringify([{ content: baseVideoUrl }]) : null;
		const targetJsonLegacy = JSON.stringify([mediaUrl]);

		const orConditions = [
			sql`${posts.mediaUrls} @> ${targetJson}::jsonb`,
			sql`${posts.mediaUrls} @> ${targetPosterJson}::jsonb`,
			sql`${posts.mediaUrls} @> ${targetJsonLegacy}::jsonb`
		];
		if (targetBaseVideoJson) {
			orConditions.push(sql`${posts.mediaUrls} @> ${targetBaseVideoJson}::jsonb`);
		}

		const [parentPost] = await db
			.select({
				id: posts.id,
				authorId: posts.authorId,
				visibility: posts.visibility,
				groupId: posts.groupId
			})
			.from(posts)
			.where(or(...orConditions))
			.limit(1);

		if (parentPost) {
			isPublicPost = parentPost.visibility === 'public';
			const [visiblePost] = await db
				.select({ id: posts.id })
				.from(posts)
				.where(and(eq(posts.id, parentPost.id), canSeePostSql(viewerId)))
				.limit(1);

			if (!visiblePost) {
				const allowedViaFederation =
					!viewerId &&
					Boolean(federatedDomain) &&
					(((parentPost.visibility === 'public' || parentPost.visibility === 'followers') &&
						(await authorHasAcceptedRemoteFollowerOnDomain(
							parentPost.authorId,
							federatedDomain!
						))) ||
						(parentPost.visibility === 'group' &&
							Boolean(parentPost.groupId) &&
							(await groupHasRemoteMemberOnDomain(parentPost.groupId!, federatedDomain!))));

				if (allowedViaFederation) {
					isRestrictedFederatedAccess = true;
				} else if (!isPublicPost && !viewerId) {
					throw error(401, 'Non autorisé. Vous devez être connecté pour voir ce média.');
				} else {
					throw error(403, "Vous n'avez pas accès à ce média.");
				}
			}
		}

		// C. Vérification pour les stories
		const [parentStory] = await db
			.select({
				id: stories.id,
				authorId: stories.authorId,
				visibility: stories.visibility,
				groupId: stories.groupId,
				expiresAt: stories.expiresAt
			})
			.from(stories)
			.where(eq(stories.mediaUrl, mediaUrl))
			.limit(1);

		if (parentStory) {
			const isExpired = parentStory.expiresAt <= new Date();
			isPublicStory = !isExpired && parentStory.visibility === 'public';

			if (parentStory.authorId !== viewerId) {
				if (isExpired) {
					// Story expirée / archivée : seul l'auteur peut y accéder (sauf si citée dans un chat participant)
					let allowedViaChatReply = false;
					if (viewerId) {
						const replyRows = await db
							.select({ id: messages.id })
							.from(messages)
							.innerJoin(chatParticipants, eq(messages.chatId, chatParticipants.chatId))
							.where(
								and(
									eq(chatParticipants.userId, viewerId),
									sql`${messages.content} LIKE ${'%' + mediaUrl + '%'}`
								)
							)
							.limit(1);
						allowedViaChatReply = replyRows.length > 0;
					}
					if (!allowedViaChatReply) {
						throw error(403, "Cette story est archivée et n'est plus accessible.");
					}
				} else {
					const allowedViaFederation =
						Boolean(federatedDomain) &&
						(parentStory.visibility === 'public' ||
							(parentStory.visibility === 'followers' &&
								(await authorHasAcceptedRemoteFollowerOnDomain(
									parentStory.authorId,
									federatedDomain!
								))) ||
							(parentStory.visibility === 'group' &&
								Boolean(parentStory.groupId) &&
								(await groupHasRemoteMemberOnDomain(parentStory.groupId!, federatedDomain!))));

					if (allowedViaFederation) {
						isRestrictedFederatedAccess = !isPublicStory;
					} else {
						if (!isPublicStory && !viewerId) {
							throw error(401, 'Non autorisé. Vous devez être connecté pour voir cette story.');
						}

						const [visibleStory] = await db
							.select({ id: stories.id })
							.from(stories)
							.where(and(eq(stories.id, parentStory.id), canSeeStorySql(viewerId)))
							.limit(1);

						if (!visibleStory) {
							let allowedViaChatReply = false;
							if (viewerId) {
								const replyRows = await db
									.select({ id: messages.id })
									.from(messages)
									.innerJoin(chatParticipants, eq(messages.chatId, chatParticipants.chatId))
									.where(
										and(
											eq(chatParticipants.userId, viewerId),
											sql`${messages.content} LIKE ${'%' + mediaUrl + '%'}`
										)
									)
									.limit(1);
								allowedViaChatReply = replyRows.length > 0;
							}
							if (!allowedViaChatReply) {
								throw error(403, "Vous n'avez pas accès à cette story.");
							}
						}
					}
				}
			}
		}

		// D. Si non rattaché à un post, chat ou story, vérifier les packs unifiés (asset_packs)
		if (!chatMsg && !parentPost && !parentStory) {
			const matchedUnifiedPacks = await db
				.select({
					id: assetPacks.id,
					ownerId: assetPacks.ownerId,
					isPublished: assetPacks.isPublished,
					isInstanceDefault: assetPacks.isInstanceDefault
				})
				.from(assetPacks)
				.where(sql`${assetPacks.payload}::text LIKE ${'%' + filename + '%'}`)
				.catch(() => []);

			if (matchedUnifiedPacks.length > 0) {
				const anyPublic = matchedUnifiedPacks.some((s) => s.isPublished || s.isInstanceDefault);
				const anyOwned = Boolean(
					viewerId && matchedUnifiedPacks.some((s) => s.ownerId === viewerId)
				);

				if (anyPublic) {
					isPublicAsset = true;
				} else if (!anyOwned) {
					if (!viewerId) {
						throw error(
							401,
							'Non autorisé. Vous devez être connecté pour accéder à cette ressource.'
						);
					}
					const unifiedIds = matchedUnifiedPacks.map((s) => s.id);
					const savedUnified = await db.query.userAssetPacks
						.findFirst({
							where: and(
								eq(userAssetPacks.userId, viewerId),
								inArray(userAssetPacks.packId, unifiedIds)
							)
						})
						.catch(() => null);

					if (!savedUnified) {
						throw error(403, "Vous n'avez pas accès à cette ressource.");
					}
				}
			} else {
				// D2. Vérification pour les médias de brouillons (strictement privés à l'auteur)
				const draftOrConditions = [
					sql`${postDrafts.items} @> ${targetJson}::jsonb`,
					sql`${postDrafts.items} @> ${targetPosterJson}::jsonb`
				];
				if (targetBaseVideoJson) {
					draftOrConditions.push(sql`${postDrafts.items} @> ${targetBaseVideoJson}::jsonb`);
				}

				const matchedDrafts = await db
					.select({ id: postDrafts.id, authorId: postDrafts.authorId })
					.from(postDrafts)
					.where(or(...draftOrConditions))
					.limit(1)
					.catch(() => []);

				if (matchedDrafts.length > 0) {
					if (!viewerId) {
						throw error(401, 'Non autorisé. Vous devez être connecté pour accéder à ce média.');
					}
					if (matchedDrafts[0].authorId !== viewerId) {
						throw error(403, 'Accès interdit. Ce média appartient à un brouillon privé.');
					}
				} else {
					// E. Politique Fail-Close : fichier non rattaché en BDD.
					// Autorisé uniquement pour un utilisateur connecté pendant la fenêtre de brouillon.
					const graceHours = settings.mediaSettings.orphanGracePeriodHours || 2;
					const isRecentUpload = Date.now() - fileMtimeMs < graceHours * 60 * 60 * 1000;
					if (!viewerId || !isRecentUpload) {
						throw error(403, "Vous n'avez pas accès à ce média.");
					}
				}
			}
		}
	}

	const isPublicImmutable =
		isPublicInstance &&
		!isRestrictedFederatedAccess &&
		(isAvatar || isPublicPost || isPublicStory || isPublicAsset) &&
		!isChatAttachment;

	return { isPublicImmutable };
}
