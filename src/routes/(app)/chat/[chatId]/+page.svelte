<script lang="ts">
	/**
	 * @component ChatConversationPage
	 * @domain chat
	 * @description Page principale d'une conversation de chat direct ou de groupe en temps réel (SSE, historique, audio et médias).
	 *
	 * @responsibilities
	 * - Synchroniser les messages entrants, modifiés et supprimés avec le store SSE global.
	 * - Assurer le défilement adaptatif avec maintien de position lors du chargement de l'historique.
	 * - Orchestrer l'en-tête, les bulles de messages, le bandeau de requêtes et la barre de saisie.
	 */

	import { onMount, untrack, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { goto, afterNavigate, invalidateAll } from '$app/navigation';
	import { globalStream } from '#lib/client/globalStreamState.svelte.ts';
	import {
		apiUpdateChatMessage,
		apiDeleteChatMessage,
		apiToggleChatMessageReaction
	} from '#lib/client/api.ts';
	import {
		getStoredChatKey,
		setStoredChatKey,
		removeStoredChatKey,
		generateSecureChatKey,
		encryptChatMessage,
		decryptChatMessage,
		getDeleteChatConfirmMessage
	} from '#lib/client/chatEncryption.ts';
	import type { PageData } from './$types';
	import type { MenuAction, StoryBundle, ChatMessage } from '#lib/types/index.ts';
	import type { StoryReplyData } from '#lib/stories.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import StoryViewerModal from '#lib/components/stories/StoryViewerModal.svelte';
	import ChatHeader from '#lib/components/chat/ChatHeader.svelte';
	import ChatEncryptionBanner from '#lib/components/chat/ChatEncryptionBanner.svelte';
	import ChatMessageItem from '#lib/components/chat/ChatMessageItem.svelte';
	import ChatAudioRecorder from '#lib/components/chat/ChatAudioRecorder.svelte';
	import ChatMessageRequestsBanner from '#lib/components/chat/ChatMessageRequestsBanner.svelte';
	import ChatInputBar from '#lib/components/chat/ChatInputBar.svelte';

	let { data }: { data: PageData } = $props();

	// 1. ÉTAT DU CHAT
	let historyMessages = $state<ChatMessage[]>([]);
	let liveMessages = $state<ChatMessage[]>([]);
	let messageOverrides = $state<Record<string, Partial<ChatMessage>>>({});
	let editingMessageId = $state<string | null>(null);
	let isSavingEdit = $state(false);
	let isDeletingChat = false;

	// Chiffrement E2EE
	let encryptionKey = $state<string | null>(
		typeof window !== 'undefined' && untrack(() => data.isEncrypted)
			? getStoredChatKey(untrack(() => data.chatId))
			: null
	);
	let decryptedMap = $state<Record<string, string | null>>({});
	let decryptedSourceMap: Record<string, string> = {};
	let currentChatIdTracker = $state<string>('');

	// Pièces jointes & audio
	let selectedFile = $state<File | null>(null);
	let selectedFilePreview = $state<string | null>(null);
	let recordedAudioUrl = $state<string | null>(null);
	let isRecording = $state(false);

	let recorderRef = $state<ReturnType<typeof ChatAudioRecorder> | null>(null);
	let inputBarRef = $state<ReturnType<typeof ChatInputBar> | null>(null);

	// Navigation et DOM
	let messagesContainerRef = $state<HTMLDivElement | null>(null);
	let messagesEndRef = $state<HTMLDivElement | null>(null);
	let canGoBack = $state(false);
	let lastProcessedMsgId = $state<string | null>(
		untrack(() => globalStream.latestMessage?.id ?? null)
	);
	let isLoadingMore = $state(false);
	let hasMore = $state(untrack(() => data.hasMore));

	// Clavier virtuel mobile
	let chatHeight = $state('100dvh');
	let chatTop = $state('0px');
	let isKeyboardOpen = $state(false);

	// Permissions
	let isDirect = $derived(data.type === 'direct');
	let amIBlocked = $derived(isDirect && data.myStatus === 'blocked');
	let targetBlocked = $derived(isDirect && data.otherUserStatus === 'blocked');
	let amIRefused = $derived(isDirect && data.myStatus === 'refused');
	let targetRefused = $derived(isDirect && data.otherUserStatus === 'refused');
	let targetPending = $derived(isDirect && data.otherUserStatus === 'pending');
	let amIPending = $derived(isDirect && data.myStatus === 'pending');
	let canWrite = $derived(data.type === 'group' ? !data.adminOnlyMessaging || data.isAdmin : true);

	// Réinitialisation de l'état local lors d'un changement de conversation (ex: bascule vers chat secret)
	$effect(() => {
		const activeId = data.chatId;
		const serverHasMore = data.hasMore;
		untrack(() => {
			if (currentChatIdTracker && currentChatIdTracker !== activeId) {
				historyMessages = [];
				liveMessages = [];
				messageOverrides = {};
				editingMessageId = null;
				decryptedMap = {};
				decryptedSourceMap = {};
				hasMore = serverHasMore;
			}
			currentChatIdTracker = activeId;
			if (data.isEncrypted) {
				encryptionKey = getStoredChatKey(activeId);
			} else {
				encryptionKey = null;
			}
		});
	});

	// Visualisation story
	let previewStoryBundle = $state<StoryBundle[]>([]);
	let isStoryModalOpen = $state(false);

	function openStoryModal(storyData: StoryReplyData) {
		previewStoryBundle = [
			{
				author: {
					id: storyData.authorId || '',
					username: storyData.authorUsername || data.otherUserUsername || '',
					name: data.title || '',
					image: data.image
				},
				stories: [
					{
						id: storyData.id,
						authorId: storyData.authorId || '',
						mediaUrl: storyData.mediaUrl,
						mediaType: storyData.mediaType,
						caption: storyData.caption || null,
						visibility: 'public',
						groupId: null,
						viewsCount: 0,
						likesCount: 0,
						expiresAt: new Date(Date.now() + 86400000).toISOString(),
						createdAt: new Date().toISOString(),
						isViewed: true,
						isLiked: false
					}
				],
				hasUnviewed: false,
				hasGroupStory: false,
				latestCreatedAt: new Date().toISOString()
			}
		];
		isStoryModalOpen = true;
	}

	let chatMessages = $derived.by(() => {
		const allMessages = [...historyMessages, ...data.messages, ...liveMessages] as ChatMessage[];
		const uniqueMessages = Array.from(new Map(allMessages.map((m) => [m.id, m])).values());
		return uniqueMessages
			.map((m) => {
				const override = messageOverrides[m.id];
				return override ? { ...m, ...override } : m;
			})
			.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
	});

	let hasSentMessages = $derived(chatMessages.some((m) => m.senderId === data.currentUserId));
	let hasReceivedMessages = $derived(
		chatMessages.some(
			(m) =>
				m.senderId !== data.currentUserId &&
				m.content !== '[deleted]' &&
				(!data.isEncrypted || Boolean(decryptedMap[m.id]))
		)
	);

	// Déchiffrement réactif des messages (100% client)
	$effect(() => {
		const isEnc = data.isEncrypted;
		const key = encryptionKey;
		const msgs = chatMessages;

		if (!isEnc || !key) {
			untrack(() => {
				if (Object.keys(decryptedMap).length > 0) {
					decryptedMap = {};
					decryptedSourceMap = {};
				}
			});
			return;
		}

		for (const msg of msgs) {
			if (!msg.content || msg.content === '[deleted]') continue;
			const cacheToken = `${key}:${msg.content}`;
			if (decryptedSourceMap[msg.id] === cacheToken) continue;

			decryptedSourceMap[msg.id] = cacheToken;
			decryptChatMessage(msg.content, key).then((plain) => {
				if (decryptedSourceMap[msg.id] === cacheToken) {
					decryptedMap[msg.id] = plain;
				}
			});
		}
	});

	// 2. SYNCHRONISATION SSE STREAM
	$effect(() => {
		globalStream.activeChatId = data.chatId;
		return () => {
			globalStream.activeChatId = null;
		};
	});

	$effect(() => {
		const msg = globalStream.latestMessage;
		if (msg && msg.id !== lastProcessedMsgId && msg.chatId === data.chatId) {
			lastProcessedMsgId = msg.id;
			untrack(() => {
				liveMessages.push(msg as ChatMessage);
				if (msg.senderId !== data.currentUserId) {
					markAsRead();
				}
				scrollToBottom();
			});
		}
	});

	$effect(() => {
		const updated = globalStream.updatedMessage;
		if (updated && updated.chatId === data.chatId) {
			untrack(() => {
				messageOverrides[updated.id] = {
					content: updated.content,
					updatedAt: updated.updatedAt,
					mediaUrl: updated.mediaUrl,
					mediaType: updated.mediaType,
					mediaName: updated.mediaName,
					mediaSize: updated.mediaSize
				};
			});
		}
	});

	$effect(() => {
		const del = globalStream.deletedMessage;
		if (del && del.chatId === data.chatId) {
			untrack(() => {
				messageOverrides[del.messageId] = {
					content: '[deleted]',
					mediaUrl: null,
					mediaType: null,
					mediaName: null,
					mediaSize: null,
					updatedAt: del.message?.updatedAt || new Date()
				};
				if (editingMessageId === del.messageId) {
					editingMessageId = null;
				}
			});
		}
	});

	$effect(() => {
		const reaction = globalStream.reactionUpdate;
		if (reaction && reaction.chatId === data.chatId) {
			untrack(() => {
				const current = messageOverrides[reaction.messageId] || {};
				const localizedReactions = reaction.reactions.map((r) => ({
					...r,
					hasReacted: r.users.some((u) => u.id === data.currentUserId)
				}));
				messageOverrides[reaction.messageId] = {
					...current,
					reactions: localizedReactions
				};
			});
		}
	});

	async function markAsRead() {
		if (isDeletingChat) return;
		try {
			await fetch('/api/chat/read', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ chatId: data.chatId })
			});
		} catch (e) {
			console.error('Erreur lecture', e);
		}
	}

	async function loadMore() {
		if (!chatMessages.length || isLoadingMore || !hasMore) return;
		isLoadingMore = true;
		const oldestDate = chatMessages[0].createdAt;

		try {
			const res = await fetch(`/api/chat/history?chatId=${data.chatId}&before=${oldestDate}`);
			if (res.ok) {
				const result = await res.json();
				const prevHeight = messagesContainerRef?.scrollHeight || 0;
				const prevScroll = messagesContainerRef?.scrollTop || 0;

				historyMessages = [...result.messages, ...historyMessages];
				hasMore = result.hasMore;

				await tick();
				if (messagesContainerRef) {
					messagesContainerRef.scrollTop =
						prevScroll + (messagesContainerRef.scrollHeight - prevHeight);
				}
			}
		} finally {
			isLoadingMore = false;
		}
	}

	afterNavigate(({ from, shallow, type }) => {
		if (shallow && type === 'goto') return;

		const fromPath = from?.url.pathname || '';
		if (
			from &&
			!fromPath.startsWith('/creer_discussion') &&
			!fromPath.endsWith('/infos') &&
			!fromPath.startsWith('/chat/')
		) {
			canGoBack = true;
		} else {
			canGoBack = false;
		}
	});

	async function scrollToBottom() {
		await tick();
		if (messagesEndRef) {
			messagesEndRef.scrollIntoView({ behavior: 'auto' });
		}
	}

	async function navigateToPairedDirectChat(targetEncrypted: boolean) {
		if (!data.otherUserUsername) {
			if (data.pairedChatId) {
				goto(resolve(`chat/${data.pairedChatId}`));
			}
			return;
		}
		try {
			const res = await fetch(`/api/chat/direct/${encodeURIComponent(data.otherUserUsername)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ isEncrypted: targetEncrypted })
			});
			if (res.ok) {
				const d = await res.json();
				if (targetEncrypted && d.isNew && d.chatId && !getStoredChatKey(d.chatId)) {
					const newKey = generateSecureChatKey();
					setStoredChatKey(d.chatId, newKey);
				}
				if (d.chatId) {
					goto(resolve(`chat/${d.chatId}`));
				}
			}
		} catch (e) {
			console.error('Erreur ouverture discussion associée:', e);
		}
	}

	let chatActions: MenuAction[] = $derived([
		...(isDirect
			? [
					{
						label: data.isEncrypted
							? 'Aller sur le chat classique'
							: data.pairedChatId
								? 'Aller sur le chat secret'
								: 'Démarrer un chat secret',
						dividerBelow: true,
						onClick: () => navigateToPairedDirectChat(!data.isEncrypted)
					}
				]
			: []),
		{
			label: data.isMuted ? 'Rétablir le son' : 'Mettre en sourdine',
			onClick: async () => {
				globalStream.setChatMuted(data.chatId, !data.isMuted);
				const formData = new FormData();
				formData.set('mute', data.isMuted ? 'false' : 'true');
				await fetch(resolve(`chat/${data.chatId}?/toggleMute`), { method: 'POST', body: formData });
				invalidateAll();
			}
		},
		{
			label: 'Supprimer la discussion',
			variant: 'danger',
			dividerBelow: isDirect,
			onClick: async () => {
				if (!confirm(getDeleteChatConfirmMessage(data.isEncrypted))) return;
				isDeletingChat = true;
				if (data.isEncrypted) {
					removeStoredChatKey(data.chatId);
				}
				globalStream.markChatAsRead(data.chatId);
				const formData = new FormData();
				formData.set('chatId', data.chatId);
				await fetch(resolve(`chat/${data.chatId}?/clearChat`), { method: 'POST', body: formData });
				await goto(resolve('chat'), { invalidateAll: true });
			}
		},
		...(isDirect
			? [
					{
						label: amIBlocked || amIRefused ? 'Débloquer' : 'Bloquer',
						variant: (amIBlocked || amIRefused ? 'default' : 'danger') as 'default' | 'danger',
						onClick: async () => {
							const actionText = amIBlocked || amIRefused ? 'débloquer' : 'bloquer';
							if (!confirm(`Voulez-vous vraiment ${actionText} cette personne ?`)) return;
							const fd = new FormData();
							const endpoint = amIBlocked || amIRefused ? 'unblockChat' : 'blockChat';

							await fetch(resolve(`chat/${data.chatId}?/${endpoint}`), {
								method: 'POST',
								body: fd
							});
							invalidateAll();
						}
					}
				]
			: [])
	]);

	async function saveEditMessage(msg: ChatMessage, content: string) {
		const trimmed = content.trim();
		if (!msg.mediaUrl && !trimmed) return;
		if (isSavingEdit) return;

		isSavingEdit = true;
		try {
			let payload = trimmed;
			if (data.isEncrypted) {
				if (!encryptionKey) {
					alert('Clé de chiffrement manquante.');
					return;
				}
				payload = await encryptChatMessage(trimmed, encryptionKey);
			}
			const res = await apiUpdateChatMessage(msg.id, payload);
			if (res.success && res.message) {
				if (data.isEncrypted && encryptionKey) {
					const cacheToken = `${encryptionKey}:${res.message.content}`;
					decryptedSourceMap[msg.id] = cacheToken;
					decryptedMap[msg.id] = trimmed;
				}
				messageOverrides[msg.id] = {
					content: res.message.content,
					updatedAt: res.message.updatedAt
				};
				editingMessageId = null;
			}
		} catch (err) {
			console.error('Erreur mise à jour message:', err);
		} finally {
			isSavingEdit = false;
		}
	}

	async function deleteMessage(msg: ChatMessage) {
		if (!confirm('Voulez-vous vraiment supprimer ce message ?')) return;
		try {
			const res = await apiDeleteChatMessage(msg.id);
			if (res.success && res.message) {
				messageOverrides[msg.id] = {
					content: '[deleted]',
					mediaUrl: null,
					mediaType: null,
					mediaName: null,
					mediaSize: null,
					updatedAt: res.message.updatedAt
				};
				if (editingMessageId === msg.id) {
					editingMessageId = null;
				}
			}
		} catch (err) {
			console.error('Erreur suppression message:', err);
		}
	}

	async function handleToggleReaction(
		msg: ChatMessage,
		emoji: import('#lib/types/index.ts').EmojiItem
	) {
		const currentReactions = msg.reactions || [];
		const existingGroupIndex = currentReactions.findIndex((r) => r.emojiId === emoji.id);
		let updatedReactions = [...currentReactions];

		if (existingGroupIndex !== -1) {
			const group = { ...updatedReactions[existingGroupIndex] };
			if (group.hasReacted) {
				const newUsers = group.users.filter((u) => u.id !== data.currentUserId);
				if (newUsers.length === 0) {
					updatedReactions.splice(existingGroupIndex, 1);
				} else {
					group.users = newUsers;
					group.count = newUsers.length;
					group.hasReacted = false;
					updatedReactions[existingGroupIndex] = group;
				}
			} else {
				group.users = [
					...group.users,
					{
						id: data.currentUserId,
						name: data.sessionUser?.name || null,
						username: data.sessionUser?.username || null,
						image: data.sessionUser?.image || null
					}
				];
				group.count = group.users.length;
				group.hasReacted = true;
				updatedReactions[existingGroupIndex] = group;
			}
		} else {
			updatedReactions.push({
				emojiId: emoji.id,
				emojiName: emoji.name,
				emojiUrl: emoji.url,
				count: 1,
				users: [
					{
						id: data.currentUserId,
						name: data.sessionUser?.name || null,
						username: data.sessionUser?.username || null,
						image: data.sessionUser?.image || null
					}
				],
				hasReacted: true
			});
		}

		messageOverrides[msg.id] = {
			...(messageOverrides[msg.id] || {}),
			reactions: updatedReactions
		};

		try {
			const res = await apiToggleChatMessageReaction(msg.id, emoji);
			if (res?.reactions) {
				const localized = res.reactions.map((r) => ({
					...r,
					hasReacted: r.users.some((u) => u.id === data.currentUserId)
				}));

				messageOverrides[msg.id] = { ...(messageOverrides[msg.id] || {}), reactions: localized };
			}
		} catch (e) {
			console.error('Erreur bascule réaction:', e);
			const current = { ...(messageOverrides[msg.id] || {}) };
			delete current.reactions;
			messageOverrides[msg.id] = current;
		}
	}

	function handleAudioComplete(file: File, url: string, autoSend: boolean) {
		selectedFile = file;
		selectedFilePreview = null;
		recordedAudioUrl = url;
		if (autoSend) {
			tick().then(() => {
				inputBarRef?.submitForm();
			});
		}
	}

	onMount(() => {
		document.documentElement.classList.add('chat-lock');
		document.body.classList.add('chat-lock');

		if (data.isEncrypted) {
			encryptionKey = getStoredChatKey(data.chatId);
		}

		globalStream.markChatAsRead(data.chatId);
		markAsRead();
		scrollToBottom();

		const refreshChat = async () => {
			if (isDeletingChat) return;
			if (data.isEncrypted) {
				encryptionKey = getStoredChatKey(data.chatId);
			}
			await invalidateAll();
			markAsRead();
			scrollToBottom();
		};

		const handleVisibilityChange = () => {
			if (document.visibilityState === 'visible') refreshChat();
		};
		const handleWindowFocus = () => refreshChat();
		const handleStorage = () => {
			if (data.isEncrypted) {
				encryptionKey = getStoredChatKey(data.chatId);
			}
		};
		const handleSwMessage = (event: MessageEvent) => {
			if (event.data?.type === 'NOTIFICATION_CLICK') refreshChat();
		};

		document.addEventListener('visibilitychange', handleVisibilityChange);
		window.addEventListener('focus', handleWindowFocus);
		window.addEventListener('storage', handleStorage);
		if ('serviceWorker' in navigator && navigator.serviceWorker) {
			navigator.serviceWorker.addEventListener('message', handleSwMessage);
		}

		let baseViewportHeight = window.visualViewport?.height || window.innerHeight;
		const handleResize = () => {
			if (!window.visualViewport) return;
			const vv = window.visualViewport;
			chatHeight = `${vv.height}px`;
			chatTop = `${vv.offsetTop}px`;
			if (vv.height > baseViewportHeight) baseViewportHeight = vv.height;
			const wasKeyboardOpen = isKeyboardOpen;
			isKeyboardOpen = baseViewportHeight - vv.height > 120;
			if (!wasKeyboardOpen && isKeyboardOpen) {
				scrollToBottom();
			} else if (wasKeyboardOpen && !isKeyboardOpen) {
				// Clavier fermé (ex: touche Retour Android) -> retirer le focus pour restaurer l'état au repos
				if (
					document.activeElement instanceof HTMLElement &&
					document.activeElement.closest('.chat-input-area')
				) {
					document.activeElement.blur();
				}
			}
		};

		const handleFocusIn = (e: FocusEvent) => {
			const target = e.target as HTMLElement | null;
			if (target && target.closest('.chat-input-area')) {
				setTimeout(scrollToBottom, 100);
				setTimeout(scrollToBottom, 300);
			}
		};

		document.addEventListener('focusin', handleFocusIn);

		if (window.visualViewport) {
			window.visualViewport.addEventListener('resize', handleResize);
			window.visualViewport.addEventListener('scroll', handleResize);
			handleResize();
		}

		return () => {
			document.removeEventListener('visibilitychange', handleVisibilityChange);
			window.removeEventListener('focus', handleWindowFocus);
			window.removeEventListener('storage', handleStorage);
			document.removeEventListener('focusin', handleFocusIn);
			if ('serviceWorker' in navigator && navigator.serviceWorker) {
				navigator.serviceWorker.removeEventListener('message', handleSwMessage);
			}
			if (window.visualViewport) {
				window.visualViewport.removeEventListener('resize', handleResize);
				window.visualViewport.removeEventListener('scroll', handleResize);
			}
			recorderRef?.cancel();
			if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
			document.documentElement.classList.remove('chat-lock');
			document.body.classList.remove('chat-lock');
			document.body.classList.remove('keyboard-open');
		};
	});

	$effect(() => {
		if (typeof document !== 'undefined') {
			document.body.classList.toggle('keyboard-open', isKeyboardOpen);
		}
		return () => {
			if (typeof document !== 'undefined') {
				document.body.classList.remove('keyboard-open');
			}
		};
	});
</script>

<div
	class="chat-page"
	style="top: {chatTop}; height: {isKeyboardOpen
		? chatHeight
		: `calc(${chatHeight} - var(--nav-height) - env(safe-area-inset-bottom, 0px))`};"
>
	<ChatHeader
		chatId={data.chatId}
		type={data.type}
		title={data.title}
		image={data.image}
		description={data.description}
		isMuted={data.isMuted}
		isEncrypted={data.isEncrypted}
		otherUserId={data.otherUserId}
		{canGoBack}
		{chatActions}
	/>

	<ChatEncryptionBanner
		chatId={data.chatId}
		title={data.title}
		chatType={data.type}
		isEncrypted={data.isEncrypted}
		{encryptionKey}
		{hasReceivedMessages}
	/>

	<div class="messages-container" bind:this={messagesContainerRef}>
		{#if hasMore}
			<div class="load-more-container">
				<button class="load-more-btn" onclick={loadMore} disabled={isLoadingMore}>
					{isLoadingMore ? 'Chargement...' : 'Charger les messages précédents'}
				</button>
			</div>
		{/if}

		{#each chatMessages as msg, idx (msg.id)}
			{const isMsgLocked = $derived(
				Boolean(
					data.isEncrypted &&
					msg.content !== '[deleted]' &&
					(!encryptionKey || !decryptedMap[msg.id])
				)
			)}
			{const displayMsg = $derived(
				data.isEncrypted && msg.content !== '[deleted]' && decryptedMap[msg.id]
					? { ...msg, content: decryptedMap[msg.id]! }
					: msg
			)}
			<ChatMessageItem
				message={displayMsg}
				currentUserId={data.currentUserId}
				currentUsername={data.currentUsername ?? undefined}
				chatType={data.type}
				isLocked={isMsgLocked}
				isEditing={editingMessageId === msg.id}
				{isSavingEdit}
				menuDirection={idx >= chatMessages.length - 2 ? 'up' : 'auto'}
				userFavoriteEmojis={data.userFavoriteEmojis}
				onToggleReaction={handleToggleReaction}
				onStartEdit={(m) => (editingMessageId = m.id)}
				onCancelEdit={() => (editingMessageId = null)}
				onSaveEdit={saveEditMessage}
				onDelete={deleteMessage}
				onOpenStoryModal={openStoryModal}
			/>
		{/each}

		{#if chatMessages.length === 0}
			<div class="empty-state">
				{#if data.isEncrypted}
					<div class="empty-encrypted-pill">
						<Icon name="status.lock" size={14} />
						<span>Chiffrement de bout en bout (AES-256-GCM)</span>
					</div>
				{/if}
				<p>Début de la conversation avec {data.title}</p>
			</div>
		{/if}

		<div bind:this={messagesEndRef}></div>
	</div>

	<!-- BANDEAU DE REQUÊTES OU DE RESTRICTION -->
	{#if amIBlocked || targetBlocked || amIRefused || targetRefused || (targetPending && !amIPending) || amIPending || !canWrite}
		<ChatMessageRequestsBanner
			title={data.title}
			isEncrypted={data.isEncrypted}
			{encryptionKey}
			{amIBlocked}
			{targetBlocked}
			{amIRefused}
			{targetRefused}
			{targetPending}
			{amIPending}
			{hasSentMessages}
			{canWrite}
			onIntroSent={(newMsg) => {
				liveMessages = [...liveMessages, newMsg];
				scrollToBottom();
			}}
		/>
	{:else}
		{#if !data.isEncrypted && !data.isRemoteDirect}
			<ChatAudioRecorder
				bind:this={recorderRef}
				bind:isRecording
				onRecordingComplete={handleAudioComplete}
			/>
		{/if}

		<ChatInputBar
			bind:this={inputBarRef}
			chatId={data.chatId}
			isEncrypted={data.isEncrypted}
			{encryptionKey}
			bind:selectedFile
			bind:selectedFilePreview
			bind:recordedAudioUrl
			{isRecording}
			onToggleVoiceRecording={() => recorderRef?.toggle()}
			onMessageSent={(newMsg) => {
				liveMessages = [...liveMessages, newMsg];
				scrollToBottom();
			}}
		/>
	{/if}
</div>

{#if isStoryModalOpen}
	<StoryViewerModal
		bundles={previewStoryBundle}
		isOpen={isStoryModalOpen}
		onClose={() => (isStoryModalOpen = false)}
	/>
{/if}

<style>
	:global(html.chat-lock),
	:global(body.chat-lock) {
		overflow: hidden !important;
		overscroll-behavior: none !important;
	}

	.chat-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 600px;
		margin: 0 auto;
		background: var(--bg-surface);
		box-sizing: border-box;
		position: fixed;
		left: 0;
		right: 0;
		z-index: 50;
	}

	:global(body.keyboard-open) .chat-page {
		z-index: 101;
	}

	.messages-container {
		flex: 1;
		overflow-y: auto;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.load-more-container {
		display: flex;
		justify-content: center;
		padding: 8px 0;
		margin-bottom: 8px;
	}

	.load-more-btn {
		background: var(--bg-subtle);
		color: var(--text-secondary);
		border: none;
		padding: 6px 16px;
		border-radius: 20px;
		font-weight: 600;
		cursor: pointer;
	}

	.empty-state {
		text-align: center;
		color: var(--text-faint);
		margin-top: 20px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
	}

	.empty-encrypted-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px 12px;
		border-radius: 999px;
		background: var(--success-soft);
		border: 1px solid var(--success-border);
		color: #15803d;
		font-size: 0.78rem;
		font-weight: 600;
	}
</style>
