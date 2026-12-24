/**
 * @module routes/api/account/export/+server
 * @description Exporte et streame l'archive portable (.tar.gz) complète du compte connecté.
 */

import fs from 'node:fs';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { exportUserAccountArchive } from '#lib/server/accountMigration/archive.ts';

export const GET: RequestHandler = async ({ request, url }) => {
	const session = await requireApiSession(request);

	try {
		const result = await exportUserAccountArchive(session.user.id, url.origin);
		const fileStat = await fs.promises.stat(result.archivePath);
		const nodeStream = fs.createReadStream(result.archivePath);

		const webStream = new ReadableStream({
			start(controller) {
				nodeStream.on('data', (chunk) => controller.enqueue(chunk));
				nodeStream.on('end', () => {
					controller.close();
					void result.cleanup();
				});
				nodeStream.on('error', (err) => {
					controller.error(err);
					void result.cleanup();
				});
			},
			cancel() {
				nodeStream.destroy();
				void result.cleanup();
			}
		});

		return new Response(webStream, {
			status: 200,
			headers: {
				'Content-Type': 'application/gzip',
				'Content-Disposition': `attachment; filename="${result.filename}"`,
				'Content-Length': String(fileStat.size),
				'Cache-Control': 'no-store'
			}
		});
	} catch (err) {
		console.error('[API account/export GET]', err);
		return json(
			{ error: err instanceof Error ? err.message : "Erreur lors de l'export du compte." },
			{ status: 500 }
		);
	}
};
