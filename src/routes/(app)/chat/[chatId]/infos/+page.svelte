<script lang="ts">
	/**
	 * @component ChatInfosPage
	 * @domain chat
	 * @description Page unifiée de consultation et de configuration d'une discussion (1v1 ou groupe) et du chiffrement de bout en bout.
	 *
	 * @responsibilities
	 * - Orchestrer les cartes modulaires de métadonnées/profil, chiffrement, membres (groupe) et actions critiques.
	 * - Proposer le retour direct vers le chat actif.
	 */

	import PageHeader from '#lib/components/navigation/PageHeader.svelte';
	import type { PageData } from './$types';
	import ChatMetaCard from '#lib/components/chat/infos/ChatMetaCard.svelte';
	import ChatEncryptionCard from '#lib/components/chat/infos/ChatEncryptionCard.svelte';
	import ChatMembersCard from '#lib/components/chat/infos/ChatMembersCard.svelte';
	import ChatDangerCard from '#lib/components/chat/infos/ChatDangerCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();

	let pageTitle = $derived(
		data.chat.type === 'group' ? t('chat.infos.groupTitle') : t('chat.infos.directTitle')
	);
</script>

<div class="chat-infos-page">
	<PageHeader title={pageTitle} back_location={`/chat/${data.chat.id}`} />

	<div class="content">
		<ChatMetaCard
			chat={data.chat}
			otherUser={data.otherUser}
			isAdmin={data.isAdmin}
			isMuted={data.isMuted}
		/>

		{#if data.chat.isEncrypted}
			<ChatEncryptionCard chatId={data.chat.id} isEncrypted={data.chat.isEncrypted} />
		{/if}

		{#if data.chat.type === 'group'}
			<ChatMembersCard
				chatId={data.chat.id}
				participants={data.participants}
				isAdmin={data.isAdmin}
				currentUserId={data.currentUserId}
			/>
		{/if}

		<ChatDangerCard
			chatId={data.chat.id}
			chatType={data.chat.type}
			isEncrypted={data.chat.isEncrypted}
			amIBlocked={data.amIBlocked}
		/>
	</div>
</div>

<style>
	.chat-infos-page {
		width: 100%;
		max-width: var(--max-content-width, 600px);
		margin: 0 auto;
		background: var(--bg-surface);
		flex: 1;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
	}

	.content {
		width: 100%;
		box-sizing: border-box;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 28px;
		overflow-y: auto;
		flex: 1;
	}
</style>
