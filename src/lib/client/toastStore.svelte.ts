/**
 * @module client/toastStore
 * @description Store Svelte 5 global pour les notifications toast (info, succès, erreur, progression d'upload/encodage).
 */

import { generateId } from '$lib/utils/id';

export type ToastVariant = 'info' | 'success' | 'error' | 'progress';

export interface ToastAction {
	label: string;
	href?: string;
	onClick?: () => void;
}

export interface ToastItem {
	id: string;
	variant: ToastVariant;
	message: string;
	detail?: string;
	/** Progression 0-100 (undefined = barre indéterminée / spinner) */
	progress?: number;
	action?: ToastAction;
	dismissible: boolean;
	durationMs: number;
}

export interface ShowToastOptions {
	id?: string;
	variant?: ToastVariant;
	message: string;
	detail?: string;
	progress?: number;
	action?: ToastAction;
	dismissible?: boolean;
	/** Durée d'affichage en ms (0 = persistant). Par défaut : 0 pour progress, 4500 pour les autres. */
	durationMs?: number;
}

export class ToastStore {
	items = $state<ToastItem[]>([]);
	private timers = new Map<string, ReturnType<typeof setTimeout>>();

	show(options: ShowToastOptions): string {
		const id = options.id || generateId();
		const variant: ToastVariant = options.variant || 'info';
		const durationMs =
			typeof options.durationMs === 'number'
				? options.durationMs
				: variant === 'progress'
					? 0
					: 4500;

		const toast: ToastItem = {
			id,
			variant,
			message: options.message,
			detail: options.detail,
			progress: options.progress,
			action: options.action,
			dismissible: options.dismissible ?? variant !== 'progress',
			durationMs
		};

		const existingIndex = this.items.findIndex((t) => t.id === id);
		if (existingIndex >= 0) {
			const next = [...this.items];
			next[existingIndex] = toast;
			this.items = next;
		} else {
			this.items = [...this.items, toast];
		}

		this.scheduleAutoDismiss(id, durationMs);
		return id;
	}

	update(id: string, patch: Partial<Omit<ToastItem, 'id'>>): void {
		const idx = this.items.findIndex((t) => t.id === id);
		if (idx < 0) return;

		const current = this.items[idx];
		const nextVariant = patch.variant ?? current.variant;
		const nextDuration =
			typeof patch.durationMs === 'number'
				? patch.durationMs
				: patch.variant && patch.variant !== 'progress' && current.durationMs === 0
					? 6000
					: current.durationMs;

		const updated: ToastItem = {
			...current,
			...patch,
			variant: nextVariant,
			durationMs: nextDuration,
			dismissible:
				typeof patch.dismissible === 'boolean'
					? patch.dismissible
					: nextVariant !== 'progress'
						? true
						: current.dismissible
		};

		const next = [...this.items];
		next[idx] = updated;
		this.items = next;

		this.scheduleAutoDismiss(id, nextDuration);
	}

	dismiss(id: string): void {
		this.clearTimer(id);
		this.items = this.items.filter((t) => t.id !== id);
	}

	clear(): void {
		for (const id of this.timers.keys()) {
			this.clearTimer(id);
		}
		this.items = [];
	}

	private scheduleAutoDismiss(id: string, durationMs: number): void {
		this.clearTimer(id);
		if (durationMs > 0) {
			const timer = setTimeout(() => {
				this.dismiss(id);
			}, durationMs);
			this.timers.set(id, timer);
		}
	}

	private clearTimer(id: string): void {
		const timer = this.timers.get(id);
		if (timer) {
			clearTimeout(timer);
			this.timers.delete(id);
		}
	}
}

export const toastStore = new ToastStore();
