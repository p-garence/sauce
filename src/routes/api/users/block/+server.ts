import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import {
	blockUserGlobal,
	unblockUserGlobal,
	getBlockedUsersList
} from '#lib/server/permissions/index.ts';
import {
	findUserIdByIdOrRemoteActorId,
	findUserIdByUsernameInsensitive
} from '#lib/server/users.ts';
import { findOrResolveUserByUsername } from '#lib/server/federation/index.ts';

export const GET: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);
	const blockedUsers = await getBlockedUsersList(session.user.id);
	return json({ blockedUsers });
};

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);
	const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	let targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
	const targetUsername = typeof body?.targetUsername === 'string' ? body.targetUsername.trim() : '';
	const action = body?.action;

	if ((!targetUserId && !targetUsername) || (action !== 'block' && action !== 'unblock')) {
		throw error(400, 'Paramètres invalides.');
	}

	// Résolution d'un auteur local ou distant (y compris depuis un post éphémère)
	let existingUser: { id: string } | null | undefined = targetUserId
		? await findUserIdByIdOrRemoteActorId(targetUserId)
		: null;

	if (!existingUser && targetUsername) {
		existingUser =
			(await findOrResolveUserByUsername(targetUsername, { fallbackOrigin: url.origin })) ??
			(await findUserIdByUsernameInsensitive(targetUsername));
	}

	if (!existingUser) {
		throw error(404, 'Utilisateur introuvable.');
	}

	targetUserId = existingUser.id;

	if (targetUserId === session.user.id) {
		throw error(400, 'Vous ne pouvez pas vous bloquer vous-même.');
	}

	if (action === 'block') {
		await blockUserGlobal(session.user.id, targetUserId);
	} else {
		await unblockUserGlobal(session.user.id, targetUserId);
	}

	return json({ success: true, action, targetUserId });
};
