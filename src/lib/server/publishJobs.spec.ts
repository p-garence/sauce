import { describe, it, expect, vi } from 'vitest';
import { enqueueAsyncPublish, getPublishJobForUser } from './publishJobs';

describe('publishJobs (encodage asynchrone côté serveur)', () => {
	it('passe de processing à done avec postId et respecte l’isolation par auteur', async () => {
		let resolvePost!: (val: { id: string }) => void;
		const runner = vi.fn(
			() =>
				new Promise<{ id: string }>((resolve) => {
					resolvePost = resolve;
				})
		);

		const job = enqueueAsyncPublish(
			{
				authorId: 'user-A',
				caption: 'Vidéo longue',
				visibility: 'public',
				layout: [{ type: 'text', text: 'Hello' }],
				files: []
			},
			runner
		);

		expect(job.status).toBe('processing');
		expect(getPublishJobForUser(job.id, 'user-A')?.status).toBe('processing');
		expect(getPublishJobForUser(job.id, 'user-B')).toBeNull();

		resolvePost({ id: 'post-999' });
		await Promise.resolve();
		await Promise.resolve();

		const doneJob = getPublishJobForUser(job.id, 'user-A');
		expect(doneJob?.status).toBe('done');
		expect(doneJob?.postId).toBe('post-999');
	});

	it('capture les erreurs de traitement dans job.error', async () => {
		const runner = vi.fn(async () => {
			throw new Error('FFmpeg crash simulé');
		});

		const job = enqueueAsyncPublish(
			{
				authorId: 'user-A',
				caption: null,
				visibility: 'public',
				layout: [],
				files: []
			},
			runner
		);

		await Promise.resolve();
		await Promise.resolve();

		const failedJob = getPublishJobForUser(job.id, 'user-A');
		expect(failedJob?.status).toBe('error');
		expect(failedJob?.error).toContain('FFmpeg crash simulé');
	});
});
