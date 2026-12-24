/**
 * @module routes/api/account/import/+server
 * @description Importe une archive portable (.tar.gz) dans le compte connecté (profil, posts, stories archivées, packs, abonnements).
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { importUserAccountArchive } from '#lib/server/accountMigration/archive.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const formData = await request.formData();
		const file = formData.get('archive');
		if (!(file instanceof File) || file.size === 0) {
			return json({ error: 'Fichier archive (.tar.gz) requis.' }, { status: 400 });
		}

		const parseBool = (key: string, defaultVal = true) => {
			const raw = formData.get(key);
			if (raw === null) return defaultVal;
			return raw === 'true' || raw === '1' || raw === 'on';
		};

		const buffer = Buffer.from(await file.arrayBuffer());
		const report = await importUserAccountArchive(
			session.user.id,
			buffer,
			{
				importProfile: parseBool('importProfile', true),
				importPosts: parseBool('importPosts', true),
				importStories: parseBool('importStories', true),
				importPacks: parseBool('importPacks', true),
				importFollowing: parseBool('importFollowing', true)
			},
			url.origin
		);

		return json({ success: true, report });
	} catch (err) {
		const message = err instanceof Error ? err.message : "Erreur lors de l'import de l'archive.";
		const status = message.includes('Quota') ? 413 : 400;
		return json({ error: message }, { status });
	}
};
