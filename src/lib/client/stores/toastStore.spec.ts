import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ToastStore } from './toastStore.svelte.ts';

describe('ToastStore', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('affiche et ferme automatiquement un toast standard après durationMs', () => {
		const store = new ToastStore();
		store.show({ message: 'Brouillon sauvegardé', variant: 'success', durationMs: 3000 });
		expect(store.items).toHaveLength(1);

		vi.advanceTimersByTime(3000);
		expect(store.items).toHaveLength(0);
	});

	it('garde un toast progress persistant puis le ferme après passage en success', () => {
		const store = new ToastStore();
		const id = store.show({ variant: 'progress', message: 'Envoi...', progress: 25 });
		expect(store.items[0].dismissible).toBe(false);

		vi.advanceTimersByTime(60000);
		expect(store.items).toHaveLength(1);

		store.update(id, {
			variant: 'success',
			message: 'Publié !',
			action: { label: 'Voir', href: '/post/123' }
		});
		expect(store.items[0].variant).toBe('success');
		expect(store.items[0].dismissible).toBe(true);
		expect(store.items[0].action?.href).toBe('/post/123');

		vi.advanceTimersByTime(6000);
		expect(store.items).toHaveLength(0);
	});
});
