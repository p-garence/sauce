/**
 * @module client/postEditor
 * @description Logique partagée entre la création (/publier) et l'édition (/modifier_post/[id])
 * d'une publication : sélection/recadrage média (images & vidéos), gestion du carrousel et calcul des tags.
 */

import { mediaEditor } from '#lib/client/stores/mediaEditorState.svelte.ts';
import { generateId } from '#lib/utils/id.ts';
import type { EditorCarouselItem } from '#lib/types/index.ts';
import type { VideoEditResult } from '#lib/components/post/editor/VideoCropModal.svelte';

export interface PostEditorAdapter {
	getItems: () => EditorCarouselItem[];
	setItems: (items: EditorCarouselItem[]) => void;
	getCurrentIndex: () => number;
	setCurrentIndex: (index: number) => void;
	getMaxMediaSizeMb: () => number;
	setErrorMessage: (message: string) => void;
	onMutate?: () => void;
}

/**
 * Découpe une saisie brute de tags en tokens normalisés (minuscules, sans `#`, max 50 caractères).
 */
export function parseTagTokens(rawInput: string): string[] {
	if (!rawInput.trim()) return [];
	return rawInput
		.split(/[\s,]+/)
		.map((t) => t.trim().toLowerCase().replace(/^#+/, '').slice(0, 50))
		.filter((t) => t.length > 0);
}

/**
 * Extrait les hashtags présents dans les panneaux texte (ou la légende) d'une publication.
 */
export function extractHashtagsFromPost(
	items: EditorCarouselItem[],
	caption: string,
	isSimpleText: boolean
): string[] {
	const text = isSimpleText
		? items[0]?.text || ''
		: `${caption || ''} ${items
				.filter((i) => i.type === 'text')
				.map((i) => i.text || '')
				.join(' ')}`;
	const matches = text.match(/#([a-zA-Z0-9_\p{L}]+)/gu);
	if (!matches) return [];
	const normalized = matches.map((m) => m.slice(1).toLowerCase());
	return normalized.filter((tag, idx) => normalized.indexOf(tag) === idx);
}

/**
 * Fusionne tags personnalisés et tags détectés en retirant ceux explicitement supprimés.
 */
export function computeActiveTags(
	customTags: string[],
	detectedTags: string[],
	removedTags: string[]
): string[] {
	const merged = [...customTags, ...detectedTags];
	return merged.filter((tag, idx) => merged.indexOf(tag) === idx && !removedTags.includes(tag));
}

/**
 * Contrôleur réactif partagé pour l'édition des slides carrousel (images, vidéos, panneaux texte).
 */
export function createPostEditorController(adapter: PostEditorAdapter) {
	let videoCropIndex = $state<number | null>(null);
	const videoCropItem = $derived(
		videoCropIndex !== null ? (adapter.getItems()[videoCropIndex] ?? null) : null
	);

	function onEditorSave(croppedFile: File) {
		const isVideo = croppedFile.type.startsWith('video');
		const newItem: EditorCarouselItem = {
			id: generateId(),
			type: isVideo ? 'video' : 'image',
			text: '',
			url: URL.createObjectURL(croppedFile),
			file: croppedFile,
			isUploading: false,
			videoCrop: null,
			videoTrim: null
		};

		const currentItems = adapter.getItems();
		if (
			currentItems.length === 1 &&
			currentItems[0].type === 'text' &&
			currentItems[0].text.trim() === ''
		) {
			adapter.setItems([newItem]);
			adapter.setCurrentIndex(0);
		} else {
			adapter.setItems([...currentItems, newItem]);
			adapter.setCurrentIndex(currentItems.length);
		}
		adapter.onMutate?.();
	}

	function handleFileSelect(e: Event) {
		const target = e.target as HTMLInputElement;
		adapter.setErrorMessage('');

		if (!target.files || target.files.length === 0) return;

		const maxMb = adapter.getMaxMediaSizeMb() || 1000;
		const maxBytes = maxMb * 1024 * 1024;
		const validFiles = Array.from(target.files).filter((file) => {
			if (file.size > maxBytes) {
				adapter.setErrorMessage(
					`Le fichier "${file.name}" dépasse la taille maximale de ${maxMb} Mo.`
				);
				return false;
			}
			return true;
		});

		const imageFiles = validFiles.filter((file) => !file.type.startsWith('video'));
		const videoFiles = validFiles.filter((file) => file.type.startsWith('video'));

		for (const videoFile of videoFiles) {
			onEditorSave(videoFile);
		}

		if (imageFiles.length > 0) {
			mediaEditor.open(imageFiles, '4:5', onEditorSave);
		} else if (videoFiles.length === 1) {
			videoCropIndex = adapter.getCurrentIndex();
		}
		target.value = '';
	}

	async function editMediaItem(index: number) {
		const currentItems = adapter.getItems();
		const item = currentItems[index];
		if (!item) return;

		let fileToEdit = item.file;
		if (!fileToEdit && item.url) {
			try {
				const res = await fetch(item.url);
				const blob = await res.blob();
				const fallbackName = item.type === 'video' ? 'video.mp4' : 'photo.webp';
				const fallbackType = item.type === 'video' ? 'video/mp4' : 'image/webp';
				const filename = item.url.split('/').pop() || fallbackName;
				fileToEdit = new File([blob], filename, { type: blob.type || fallbackType });
			} catch (e) {
				console.error('Impossible de charger le média pour modification:', e);
				return;
			}
		}

		if (!fileToEdit) return;

		if (item.type === 'video') {
			if (!item.file) {
				const next = [...adapter.getItems()];
				next[index] = {
					...item,
					file: fileToEdit,
					url: URL.createObjectURL(fileToEdit),
					poster: undefined
				};
				adapter.setItems(next);
			}
			videoCropIndex = index;
			return;
		}

		mediaEditor.open([fileToEdit], '4:5', (croppedFile: File) => {
			if (item.url && item.url.startsWith('blob:')) {
				URL.revokeObjectURL(item.url);
			}
			const next = [...adapter.getItems()];
			next[index] = {
				...item,
				file: croppedFile,
				url: URL.createObjectURL(croppedFile),
				poster: undefined,
				isUploading: false,
				type: croppedFile.type.startsWith('video') ? 'video' : 'image'
			};
			adapter.setItems(next);
			adapter.onMutate?.();
		});
	}

	function handleApplyVideoEdit(result: VideoEditResult) {
		if (videoCropIndex === null) return;
		const currentItems = adapter.getItems();
		const item = currentItems[videoCropIndex];
		if (item && item.type === 'video') {
			const next = [...currentItems];
			next[videoCropIndex] = {
				...item,
				videoCrop: result.crop,
				videoTrim: result.trim,
				videoMuted: result.muted
			};
			adapter.setItems(next);
			adapter.onMutate?.();
		}
		videoCropIndex = null;
	}

	function closeVideoCrop() {
		videoCropIndex = null;
	}

	function addTextPanel() {
		const currentItems = adapter.getItems();
		adapter.setItems([
			...currentItems,
			{
				id: generateId(),
				type: 'text',
				text: '',
				url: '',
				file: null,
				isUploading: false,
				align: 'center'
			}
		]);
		adapter.setCurrentIndex(currentItems.length);
		adapter.onMutate?.();
	}

	function move(index: number, direction: 'left' | 'right') {
		const currentItems = adapter.getItems();
		const newIndex = direction === 'left' ? index - 1 : index + 1;
		if (newIndex >= 0 && newIndex < currentItems.length) {
			const next = [...currentItems];
			const temp = next[index];
			next[index] = next[newIndex];
			next[newIndex] = temp;
			adapter.setItems(next);
			adapter.setCurrentIndex(newIndex);
			adapter.onMutate?.();
		}
	}

	return {
		get videoCropIndex() {
			return videoCropIndex;
		},
		get videoCropItem() {
			return videoCropItem;
		},
		handleFileSelect,
		onEditorSave,
		editMediaItem,
		handleApplyVideoEdit,
		closeVideoCrop,
		addTextPanel,
		move
	};
}
