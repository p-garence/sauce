/**
 * @module server/posts/visibility
 * @description Mise à jour en masse de la visibilité des publications et stories.
 */

import { db } from '#lib/server/db/index.ts';
import { posts, stories, userGroups } from '#lib/server/db/schema/index.ts';
import { eq, and, inArray, isNull } from 'drizzle-orm';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import {
	deliverPostDeleteToRemoteFollowers,
	deliverPostUpsertToRemoteFollowers,
	isFederatablePostVisibility
} from '#lib/server/federation/postDelivery.ts';
import { notifyRecoPostDelete, syncUserPublicPostsToReco } from '#lib/server/reco/index.ts';
import type { PostVisibility } from '#lib/types/index.ts';

export interface BulkVisibilityInput {
	visibility: PostVisibility;
	groupId?: string | null;
	updatePosts?: boolean;
	updateStories?: boolean;
}

async function propagateBulkPostVisibilityToFederation(
	userId: string,
	postIds: string[],
	newVisibility: PostVisibility
): Promise<void> {
	if (postIds.length === 0) return;

	for (const postId of postIds) {
		if (isFederatablePostVisibility(newVisibility)) {
			await deliverPostUpsertToRemoteFollowers(postId);
		} else {
			await deliverPostDeleteToRemoteFollowers({ postId, authorId: userId });
		}
	}
}

/**
 * Met à jour en masse la visibilité des posts et/ou stories d'un utilisateur
 * (ex: passage en followers, privé ou groupe dédié).
 */
export async function bulkUpdateVisibility(userId: string, input: BulkVisibilityInput) {
	const { visibility, groupId, updatePosts = true, updateStories = true } = input;

	if (visibility === 'public') {
		const settings = await getInstanceSettings();
		if (!settings.privacySettings.isPublicInstance) {
			throw new Error(
				"La visibilité publique n'est pas autorisée lorsque l'instance est en mode privé."
			);
		}
	}

	if (visibility === 'group') {
		if (!groupId) {
			throw new Error('Veuillez sélectionner un groupe valide.');
		}
		const targetGroup = await db.query.userGroups.findFirst({
			where: and(eq(userGroups.id, groupId), eq(userGroups.ownerId, userId))
		});
		if (!targetGroup) {
			throw new Error('Groupe introuvable ou non autorisé.');
		}
	}

	if (updatePosts) {
		const updated = await db
			.update(posts)
			.set({
				visibility,
				groupId: visibility === 'group' ? (groupId ?? null) : null,
				isFederated: visibility === 'public'
			})
			.where(and(eq(posts.authorId, userId), isNull(posts.sourceDomain)))
			.returning({ id: posts.id });

		if (updated.length > 0) {
			const updatedIds = updated.map((r) => r.id);
			void propagateBulkPostVisibilityToFederation(userId, updatedIds, visibility).catch((err) =>
				console.error('[Federation] Erreur propagation bulkUpdateVisibility:', err)
			);
			if (visibility === 'public') {
				void syncUserPublicPostsToReco(userId).catch(() => {});
			} else {
				void notifyRecoPostDelete(updatedIds).catch(() => {});
			}
		}
	}

	if (updateStories) {
		await db
			.update(stories)
			.set({
				visibility,
				groupId: visibility === 'group' ? (groupId ?? null) : null
			})
			.where(eq(stories.authorId, userId));
	}
}

/**
 * Restreint tous les posts publics d'un utilisateur au cercle de ses abonnés ('followers').
 */
export async function makePostsConnections(userId: string) {
	const updated = await db
		.update(posts)
		.set({ visibility: 'followers', isFederated: false })
		.where(
			and(eq(posts.authorId, userId), eq(posts.visibility, 'public'), isNull(posts.sourceDomain))
		)
		.returning({ id: posts.id });

	if (updated.length > 0) {
		const updatedIds = updated.map((r) => r.id);
		void propagateBulkPostVisibilityToFederation(userId, updatedIds, 'followers').catch((err) =>
			console.error('[Federation] Erreur propagation makePostsConnections:', err)
		);
		void notifyRecoPostDelete(updatedIds).catch(() => {});
	}
}

/**
 * Restreint tous les posts non-privés d'un utilisateur en mode strictement 'private'.
 */
export async function makePostsPrivate(userId: string) {
	const updated = await db
		.update(posts)
		.set({ visibility: 'private', isFederated: false })
		.where(
			and(
				eq(posts.authorId, userId),
				inArray(posts.visibility, ['public', 'followers', 'network']),
				isNull(posts.sourceDomain)
			)
		)
		.returning({ id: posts.id });

	if (updated.length > 0) {
		const updatedIds = updated.map((r) => r.id);
		void propagateBulkPostVisibilityToFederation(userId, updatedIds, 'private').catch((err) =>
			console.error('[Federation] Erreur propagation makePostsPrivate:', err)
		);
		void notifyRecoPostDelete(updatedIds).catch(() => {});
	}
}
