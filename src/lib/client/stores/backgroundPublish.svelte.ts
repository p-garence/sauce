/**
 * @module client/backgroundPublish
 * @description Orchestre l'upload en arrière-plan via XMLHttpRequest (progression % réelle)
 * et le suivi du job d'encodage serveur, avec mise à jour du toast global sans rafraîchissement brutal.
 */

import { resolve } from '$app/paths';
import { toastStore } from '#lib/client/stores/toastStore.svelte.ts';
import { clearMainFeedState } from '#lib/client/stores/feedMemory.svelte.ts';
import { clearProfileState } from '#lib/client/stores/profileMemory.svelte.ts';
import type { EditorCarouselItem } from '#lib/types/index.ts';

const BACKGROUND_UPLOAD_SIZE_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 Mo
const POLL_INTERVAL_MS = 2000;
const MAX_POLL_ATTEMPTS = 300; // 10 minutes max

/**
 * Détermine si la publication doit passer par l'upload arrière-plan + encodage asynchrone
 * (dès qu'il y a une vidéo locale ou plus de 5 Mo de fichiers à envoyer).
 */
export function shouldUseBackgroundPublish(items: EditorCarouselItem[]): boolean {
	let totalLocalBytes = 0;
	for (const item of items) {
		if (item.file) {
			if (item.type === 'video' || item.file.type.startsWith('video/')) {
				return true;
			}
			totalLocalBytes += item.file.size || 0;
		}
	}
	return totalLocalBytes >= BACKGROUND_UPLOAD_SIZE_THRESHOLD_BYTES;
}

function pollJobStatus(jobId: string, toastId: string, username?: string): void {
	let attempts = 0;

	const tick = async () => {
		attempts += 1;
		try {
			const res = await fetch(resolve(`api/posts/async/${jobId}`), { cache: 'no-store' });
			if (!res.ok) {
				if (res.status === 404 || attempts >= MAX_POLL_ATTEMPTS) {
					toastStore.update(toastId, {
						variant: 'error',
						message: 'Suivi de publication interrompu',
						detail: 'Vérifiez votre profil pour confirmer la mise en ligne.',
						durationMs: 0
					});
					return;
				}
				setTimeout(tick, POLL_INTERVAL_MS);
				return;
			}

			const data = (await res.json()) as {
				job?: {
					status: 'processing' | 'done' | 'error';
					postId: string | null;
					error: string | null;
				};
			};
			const job = data.job;

			if (!job || job.status === 'processing') {
				if (attempts < MAX_POLL_ATTEMPTS) {
					setTimeout(tick, POLL_INTERVAL_MS);
				} else {
					toastStore.update(toastId, {
						variant: 'info',
						message: 'Traitement toujours en cours…',
						detail: 'Votre publication apparaîtra sur votre profil dès la fin de l’encodage.',
						progress: undefined,
						dismissible: true,
						durationMs: 0
					});
				}
				return;
			}

			if (job.status === 'done') {
				// Invalider silencieusement les caches mémoire sans interrompre la navigation en cours
				clearMainFeedState();
				if (username) {
					clearProfileState(username, 'posts');
				}

				toastStore.update(toastId, {
					variant: 'success',
					message: 'Publication prête !',
					detail: undefined,
					progress: undefined,
					action: job.postId ? { label: 'Voir', href: resolve(`post/${job.postId}`) } : undefined,
					durationMs: 10000
				});
				return;
			}

			toastStore.update(toastId, {
				variant: 'error',
				message: 'Échec de la publication',
				detail: job.error || 'Une erreur est survenue lors du traitement.',
				progress: undefined,
				durationMs: 0
			});
		} catch {
			if (attempts < MAX_POLL_ATTEMPTS) {
				setTimeout(tick, POLL_INTERVAL_MS);
			} else {
				toastStore.update(toastId, {
					variant: 'error',
					message: 'Connexion perdue pendant le traitement',
					detail: 'Vérifiez votre profil dans quelques instants.',
					progress: undefined,
					durationMs: 0
				});
			}
		}
	};

	setTimeout(tick, POLL_INTERVAL_MS);
}

/**
 * Lance l'upload d'un post en arrière-plan via XMLHttpRequest avec progression en direct
 * dans le toast global.
 */
export function startBackgroundPublish(options: {
	formData: FormData;
	username?: string;
	hasVideo?: boolean;
}): void {
	const { formData, username, hasVideo = false } = options;

	const toastId = toastStore.show({
		variant: 'progress',
		message: 'Envoi de la publication…',
		detail: '0 %',
		progress: 0,
		dismissible: false,
		durationMs: 0
	});

	const xhr = new XMLHttpRequest();
	xhr.open('POST', resolve('api/posts/async'));

	xhr.upload.onprogress = (event) => {
		if (!event.lengthComputable || event.total === 0) return;
		const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
		toastStore.update(toastId, {
			message: 'Envoi de la publication…',
			detail: `${pct} %`,
			progress: pct
		});
	};

	xhr.upload.onload = () => {
		toastStore.update(toastId, {
			message: hasVideo ? 'Traitement de la vidéo…' : 'Traitement en cours…',
			detail: 'Finalisation en arrière-plan',
			progress: undefined
		});
	};

	xhr.onload = () => {
		try {
			const res = JSON.parse(xhr.responseText || '{}') as {
				success?: boolean;
				jobId?: string;
				message?: string;
			};

			if (xhr.status >= 200 && xhr.status < 300 && res.success && res.jobId) {
				pollJobStatus(res.jobId, toastId, username);
			} else {
				toastStore.update(toastId, {
					variant: 'error',
					message: 'Échec de la publication',
					detail: res.message || `Erreur serveur (HTTP ${xhr.status}).`,
					progress: undefined,
					action:
						xhr.status >= 500
							? { label: 'Réessayer', onClick: () => startBackgroundPublish(options) }
							: undefined,
					durationMs: 0
				});
			}
		} catch {
			toastStore.update(toastId, {
				variant: 'error',
				message: 'Échec de la publication',
				detail: `Réponse serveur invalide (HTTP ${xhr.status}).`,
				progress: undefined,
				action: { label: 'Réessayer', onClick: () => startBackgroundPublish(options) },
				durationMs: 0
			});
		}
	};

	xhr.onerror = () => {
		toastStore.update(toastId, {
			variant: 'error',
			message: 'Échec de l’envoi',
			detail: 'Erreur réseau pendant le téléversement.',
			progress: undefined,
			action: { label: 'Réessayer', onClick: () => startBackgroundPublish(options) },
			durationMs: 0
		});
	};

	xhr.send(formData);
}

/**
 * Lance l'envoi et le traitement en arrière-plan d'une modification de post existant
 * via XMLHttpRequest avec progression en direct dans le toast global.
 */
export function startBackgroundPostUpdate(options: {
	postId: string;
	formData: FormData;
	username?: string;
	hasVideo?: boolean;
}): void {
	const { postId, formData, username, hasVideo = false } = options;

	const toastId = toastStore.show({
		variant: 'progress',
		message: 'Enregistrement de la publication…',
		detail: '0 %',
		progress: 0,
		dismissible: false,
		durationMs: 0
	});

	const xhr = new XMLHttpRequest();
	xhr.open('POST', resolve(`api/posts/${postId}/async`));

	xhr.upload.onprogress = (event) => {
		if (!event.lengthComputable || event.total === 0) return;
		const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
		toastStore.update(toastId, {
			message: 'Enregistrement de la publication…',
			detail: `${pct} %`,
			progress: pct
		});
	};

	xhr.upload.onload = () => {
		toastStore.update(toastId, {
			message: hasVideo ? 'Traitement de la vidéo…' : 'Traitement en cours…',
			detail: 'Finalisation en arrière-plan',
			progress: undefined
		});
	};

	xhr.onload = () => {
		try {
			const res = JSON.parse(xhr.responseText || '{}') as {
				success?: boolean;
				jobId?: string;
				message?: string;
			};

			if (xhr.status >= 200 && xhr.status < 300 && res.success && res.jobId) {
				pollJobStatus(res.jobId, toastId, username);
			} else {
				toastStore.update(toastId, {
					variant: 'error',
					message: 'Échec de la mise à jour',
					detail: res.message || `Erreur serveur (HTTP ${xhr.status}).`,
					progress: undefined,
					action:
						xhr.status >= 500
							? { label: 'Réessayer', onClick: () => startBackgroundPostUpdate(options) }
							: undefined,
					durationMs: 0
				});
			}
		} catch {
			toastStore.update(toastId, {
				variant: 'error',
				message: 'Échec de la mise à jour',
				detail: `Réponse serveur invalide (HTTP ${xhr.status}).`,
				progress: undefined,
				action: { label: 'Réessayer', onClick: () => startBackgroundPostUpdate(options) },
				durationMs: 0
			});
		}
	};

	xhr.onerror = () => {
		toastStore.update(toastId, {
			variant: 'error',
			message: 'Échec de l’envoi',
			detail: 'Erreur réseau pendant le téléversement.',
			progress: undefined,
			action: { label: 'Réessayer', onClick: () => startBackgroundPostUpdate(options) },
			durationMs: 0
		});
	};

	xhr.send(formData);
}

/**
 * Lance l'upload et le traitement d'une story en arrière-plan via XMLHttpRequest
 * avec progression en direct dans le toast global (même logique unifiée que les posts).
 */
export function startBackgroundStoryPublish(options: {
	formData: FormData;
	username?: string;
	hasVideo?: boolean;
}): void {
	const { formData, username, hasVideo = false } = options;

	const toastId = toastStore.show({
		variant: 'progress',
		message: 'Envoi de la story…',
		detail: '0 %',
		progress: 0,
		dismissible: false,
		durationMs: 0
	});

	const xhr = new XMLHttpRequest();
	xhr.open('POST', resolve('api/stories'));

	xhr.upload.onprogress = (event) => {
		if (!event.lengthComputable || event.total === 0) return;
		const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
		toastStore.update(toastId, {
			message: 'Envoi de la story…',
			detail: `${pct} %`,
			progress: pct
		});
	};

	xhr.upload.onload = () => {
		toastStore.update(toastId, {
			message: hasVideo ? 'Traitement de la vidéo…' : 'Finalisation de la story…',
			detail: 'Traitement en arrière-plan',
			progress: undefined
		});
	};

	xhr.onload = () => {
		try {
			const res = JSON.parse(xhr.responseText || '{}') as {
				success?: boolean;
				story?: { id?: string };
				message?: string;
			};

			if (xhr.status >= 200 && xhr.status < 300 && res.success) {
				clearMainFeedState();
				if (username) {
					clearProfileState(username, 'posts');
				}

				const storyId = res.story?.id;
				toastStore.update(toastId, {
					variant: 'success',
					message: 'Story publiée !',
					detail: undefined,
					progress: undefined,
					action: storyId ? { label: 'Voir', href: resolve(`story/${storyId}`) } : undefined,
					durationMs: 10000
				});
			} else {
				toastStore.update(toastId, {
					variant: 'error',
					message: 'Échec de la publication de la story',
					detail: res.message || `Erreur serveur (HTTP ${xhr.status}).`,
					progress: undefined,
					action:
						xhr.status >= 500
							? { label: 'Réessayer', onClick: () => startBackgroundStoryPublish(options) }
							: undefined,
					durationMs: 0
				});
			}
		} catch {
			toastStore.update(toastId, {
				variant: 'error',
				message: 'Échec de la publication de la story',
				detail: `Réponse serveur invalide (HTTP ${xhr.status}).`,
				progress: undefined,
				action: { label: 'Réessayer', onClick: () => startBackgroundStoryPublish(options) },
				durationMs: 0
			});
		}
	};

	xhr.onerror = () => {
		toastStore.update(toastId, {
			variant: 'error',
			message: 'Échec de l’envoi de la story',
			detail: 'Erreur réseau pendant le téléversement.',
			progress: undefined,
			action: { label: 'Réessayer', onClick: () => startBackgroundStoryPublish(options) },
			durationMs: 0
		});
	};

	xhr.send(formData);
}
