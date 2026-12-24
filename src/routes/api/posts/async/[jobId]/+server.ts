import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiSession } from '#lib/server/auth.ts';
import { getPublishJobForUser } from '#lib/server/publishJobs.ts';

export const GET: RequestHandler = async ({ params, request }) => {
	const session = await requireApiSession(request);
	const job = getPublishJobForUser(params.jobId, session.user.id);

	if (!job) {
		return json({ error: 'Job introuvable.' }, { status: 404 });
	}

	return json({
		job: {
			id: job.id,
			status: job.status,
			postId: job.postId,
			error: job.error
		}
	});
};
