/**
 * @module server/publishJobs
 * @description Registre en mémoire des jobs de publication asynchrone (upload vidéo / encodage FFmpeg en arrière-plan).
 */

import crypto from 'node:crypto';
import {
	publishPost,
	updatePublishedPost,
	type PublishPostInput,
	type UpdatePublishedPostInput
} from '#lib/server/posts/index.ts';

export type PublishJobStatus = 'processing' | 'done' | 'error';

export interface PublishJobRecord {
	id: string;
	authorId: string;
	status: PublishJobStatus;
	postId: string | null;
	error: string | null;
	createdAt: number;
	updatedAt: number;
}

const JOB_TTL_MS = 30 * 60 * 1000; // 30 minutes
const jobs = new Map<string, PublishJobRecord>();

function pruneExpiredJobs(): void {
	const cutoff = Date.now() - JOB_TTL_MS;
	for (const [id, job] of jobs) {
		if (job.updatedAt < cutoff && job.status !== 'processing') {
			jobs.delete(id);
		}
	}
}

/**
 * Enregistre un job de publication et lance `publishPost` (dont FFmpeg) en arrière-plan.
 * Retourne immédiatement l'identifiant du job pour éviter tout timeout HTTP/Nginx.
 */
export function enqueueAsyncPublish(
	input: PublishPostInput,
	runner: (data: PublishPostInput) => Promise<{ id: string }> = publishPost
): PublishJobRecord {
	pruneExpiredJobs();

	const now = Date.now();
	const job: PublishJobRecord = {
		id: crypto.randomUUID(),
		authorId: input.authorId,
		status: 'processing',
		postId: null,
		error: null,
		createdAt: now,
		updatedAt: now
	};

	jobs.set(job.id, job);

	void runner(input)
		.then((post) => {
			const current = jobs.get(job.id);
			if (!current) return;
			current.status = 'done';
			current.postId = post.id;
			current.updatedAt = Date.now();
		})
		.catch((err: unknown) => {
			const current = jobs.get(job.id);
			if (!current) return;
			current.status = 'error';
			current.error = err instanceof Error ? err.message : 'Erreur lors du traitement du post.';
			current.updatedAt = Date.now();
		});

	return job;
}

/**
 * Enregistre un job de modification de post et lance `updatePublishedPost` (dont FFmpeg) en arrière-plan.
 */
export function enqueueAsyncPostUpdate(
	input: UpdatePublishedPostInput,
	runner: (data: UpdatePublishedPostInput) => Promise<{ id: string }> = updatePublishedPost
): PublishJobRecord {
	pruneExpiredJobs();

	const now = Date.now();
	const job: PublishJobRecord = {
		id: crypto.randomUUID(),
		authorId: input.authorId,
		status: 'processing',
		postId: input.postId,
		error: null,
		createdAt: now,
		updatedAt: now
	};

	jobs.set(job.id, job);

	void runner(input)
		.then((post) => {
			const current = jobs.get(job.id);
			if (!current) return;
			current.status = 'done';
			current.postId = post.id;
			current.updatedAt = Date.now();
		})
		.catch((err: unknown) => {
			const current = jobs.get(job.id);
			if (!current) return;
			current.status = 'error';
			current.error = err instanceof Error ? err.message : 'Erreur lors de la mise à jour du post.';
			current.updatedAt = Date.now();
		});

	return job;
}

/**
 * Récupère l'état d'un job de publication, strictement filtré par auteur (anti-IDOR).
 */
export function getPublishJobForUser(jobId: string, authorId: string): PublishJobRecord | null {
	pruneExpiredJobs();
	const job = jobs.get(jobId);
	if (!job || job.authorId !== authorId) return null;
	return job;
}
