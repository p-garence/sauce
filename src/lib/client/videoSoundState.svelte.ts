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
