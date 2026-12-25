/**
 * @module client/videoSoundState
 * @description Préférence globale et persistante (localStorage) de l'état sonore (mute/unmute) des lecteurs vidéo.
 */

const STORAGE_KEY = 'sauce_video_muted';

function readInitialMuted(): boolean {
	if (typeof window === 'undefined') return true;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (raw === 'false') return false;
		if (raw === 'true') return true;
	} catch {
		// Ignorer si localStorage indisponible
	}
	return true;
}

function createVideoSoundState() {
	let muted = $state<boolean>(readInitialMuted());

	function persist(next: boolean) {
		if (typeof window === 'undefined') return;
		try {
			window.localStorage.setItem(STORAGE_KEY, next ? 'true' : 'false');
		} catch {
			// Ignorer si localStorage indisponible
		}
	}

	return {
		get muted(): boolean {
			return muted;
		},
		setMuted(next: boolean) {
			muted = next;
			persist(next);
		},
		toggle(): boolean {
			const next = !muted;
			muted = next;
			persist(next);
			return next;
		}
	};
}

export const videoSoundState = createVideoSoundState();

interface ExtendedHTMLVideoElement extends HTMLVideoElement {
	mozHasAudio?: boolean;
	webkitAudioDecodedByteCount?: number;
	audioTracks?: { length: number };
}

/**
 * Détecte si un élément `<video>` possède une piste audio.
 * Retourne `true` (audio présent), `false` (muet / sans piste audio), ou `null` si encore indéterminé.
 */
export function detectVideoHasAudio(video: HTMLVideoElement | null): boolean | null {
	if (!video) return null;
	const ext = video as ExtendedHTMLVideoElement;

	if (typeof ext.mozHasAudio === 'boolean') {
		return ext.mozHasAudio;
	}
	if (ext.audioTracks && typeof ext.audioTracks.length === 'number') {
		return ext.audioTracks.length > 0;
	}
	if (typeof ext.webkitAudioDecodedByteCount === 'number') {
		if (ext.webkitAudioDecodedByteCount > 0) return true;
		if (video.currentTime > 0.25) return false;
		return null;
	}
	return null;
}
