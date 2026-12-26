export type IconCategory = 'navigation' | 'actions' | 'media' | 'status';

export type IconTier = 'essential' | 'advanced';

export type IconId =
	// 1. Navigation principale
	| 'nav.feed'
	| 'nav.publish'
	| 'nav.chat'
	| 'nav.explore'
	| 'nav.notifications'
	| 'nav.settings'

	// 2. Actions & Interactions universelles
	| 'action.like'
	| 'action.like_outline'
	| 'action.comment'
	| 'action.menu'
	| 'action.edit'
	| 'action.delete'
	| 'action.close'
	| 'action.search'
	| 'action.add'
	| 'action.check'
	| 'action.copy_link'
	| 'action.emoji'
	| 'action.up'
	| 'action.download'
	| 'action.attachment'
	| 'action.mic'
	| 'action.external'

	// 3. Médias & Lecteur
	| 'media.camera'
	| 'media.image'
	| 'media.video'
	| 'media.carousel'
	| 'media.text'
	| 'media.prev'
	| 'media.next'
	| 'media.play'
	| 'media.pause'
	| 'media.volume'
	| 'media.mute'

	// 4. Statuts & Relations
	| 'status.visibility'
	| 'status.visibility_off'
	| 'status.lock'
	| 'status.tag'
	| 'status.palette'
	| 'status.users'
	| 'status.time'
	| 'status.server'
	| 'status.ban'
	| 'source.rss';

export type IconPack = 'original' | 'lucide' | 'sauce';
