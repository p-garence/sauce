import type { Component } from 'svelte';
import type { IconId } from './types';
import {
	House,
	PlusSquare,
	MessageCircle,
	Compass,
	Bell,
	Settings,
	Heart,
	MessageSquare,
	Ellipsis,
	Pencil,
	Trash,
	X,
	ChevronLeft,
	ChevronRight,
	Search,
	Plus,
	Check,
	Link,
	ArrowUp,
	Download,
	Camera,
	Image,
	Video,
	Layers,
	Type,
	Volume2,
	VolumeX,
	Play,
	Pause,
	Eye,
	EyeOff,
	Lock,
	Tag,
	Palette,
	Users,
	Clock,
	Server,
	Ban,
	Paperclip,
	Mic,
	Rss,
	ExternalLink,
	Smile
} from '@lucide/svelte';

/**
 * Mappage du pack "Original" : émojis et symboles natifs textuels
 */
export const ORIGINAL_ICONS: Record<IconId, string> = {
	// 1. Navigation
	'nav.feed': '🏠',
	'nav.publish': '➕',
	'nav.chat': '💬',
	'nav.explore': '🔍',
	'nav.notifications': '🔔',
	'nav.settings': '⚙️',

	// 2. Actions & Interactions
	'action.like': '❤️',
	'action.like_outline': '🤍',
	'action.comment': '💬',
	'action.menu': '⋯',
	'action.edit': '✏️',
	'action.delete': '🗑️',
	'action.close': '✕',
	'action.search': '🔍',
	'action.add': '➕',
	'action.check': '✓',
	'action.copy_link': '🔗',
	'action.emoji': '😊',
	'action.up': '⬆️',
	'action.download': '⬇️',
	'action.attachment': '📎',
	'action.mic': '🎤',
	'action.external': '↗️',

	// 3. Médias & Lecteur
	'media.camera': '📷',
	'media.image': '🖼️',
	'media.video': '🎥',
	'media.carousel': '📑',
	'media.text': '🔤',
	'media.prev': '‹',
	'media.next': '›',
	'media.play': '▶️',
	'media.pause': '⏸️',
	'media.volume': '🔊',
	'media.mute': '🔇',

	// 4. Statuts & Relations
	'status.visibility': '👁️',
	'status.visibility_off': '🙈',
	'status.lock': '🔒',
	'status.tag': '🏷️',
	'status.palette': '🎨',
	'status.users': '👥',
	'status.time': '⏳',
	'status.server': '🖥️',
	'status.ban': '⛔',
	'source.rss': '📡'
};

/**
 * Mappage du pack "Lucide" : composants vectoriels modernes (@lucide/svelte)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const LUCIDE_ICONS: Record<IconId, Component<any>> = {
	// 1. Navigation
	'nav.feed': House,
	'nav.publish': PlusSquare,
	'nav.chat': MessageCircle,
	'nav.explore': Compass,
	'nav.notifications': Bell,
	'nav.settings': Settings,

	// 2. Actions & Interactions
	'action.like': Heart,
	'action.like_outline': Heart,
	'action.comment': MessageSquare,
	'action.menu': Ellipsis,
	'action.edit': Pencil,
	'action.delete': Trash,
	'action.close': X,
	'action.search': Search,
	'action.add': Plus,
	'action.check': Check,
	'action.copy_link': Link,
	'action.emoji': Smile,
	'action.up': ArrowUp,
	'action.download': Download,
	'action.attachment': Paperclip,
	'action.mic': Mic,
	'action.external': ExternalLink,

	// 3. Médias & Lecteur
	'media.camera': Camera,
	'media.image': Image,
	'media.video': Video,
	'media.carousel': Layers,
	'media.text': Type,
	'media.prev': ChevronLeft,
	'media.next': ChevronRight,
	'media.play': Play,
	'media.pause': Pause,
	'media.volume': Volume2,
	'media.mute': VolumeX,

	// 4. Statuts & Relations
	'status.visibility': Eye,
	'status.visibility_off': EyeOff,
	'status.lock': Lock,
	'status.tag': Tag,
	'status.palette': Palette,
	'status.users': Users,
	'status.time': Clock,
	'status.server': Server,
	'status.ban': Ban,
	'source.rss': Rss
};

/**
 * Convertit un identifiant d'icône (ex: "action.like") en nom de fichier SVG pour le pack Sauce (ex: "action_like")
 */
export function getSauceIconBaseName(id: IconId): string {
	return id.replace(/\./g, '_');
}

export const getCustomIconBaseName = getSauceIconBaseName;
