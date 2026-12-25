import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { getKey, registerNewUser, type RegisteredUser } from './helpers';

test.describe.serial('Panneau Infos Unifié & Discussions Chiffrées (E2EE)', () => {
	let contextSender: BrowserContext;
	let contextReceiver: BrowserContext;
	let pageSender: Page;
	let pageReceiver: Page;

	let sender: RegisteredUser;
	let receiver: RegisteredUser;

	let classicChatId = '';
	let encryptedChatId = '';
	let sharedKeyHex = '';
	const secretMessageText = `Secret top confidentiel ${Date.now()}`;
	const secretReplyText = `Réponse chiffrée ${Date.now()}`;

	test.beforeAll(async ({ browser }) => {
		const keySender = getKey(13);
		const keyReceiver = getKey(14);

		contextSender = await browser.newContext();
		pageSender = await contextSender.newPage();
		sender = await registerNewUser(pageSender, keySender, {
			name: 'Alice Crypto'
		});

		contextReceiver = await browser.newContext();
		pageReceiver = await contextReceiver.newPage();
		receiver = await registerNewUser(pageReceiver, keyReceiver, {
			name: 'Bob Crypto'
		});
	});

	test.afterAll(async () => {
		await contextSender?.close();
		await contextReceiver?.close();
	});

	test('1. Discussion 1v1 classique et panneau /infos unifié', async () => {
		await pageSender.goto('/creer_discussion');
		const searchInput = pageSender.locator('.search-input-wrapper input');
		await searchInput.fill(receiver.username);

		const userResult = pageSender.locator(`.user-row:has-text("${receiver.username}")`);
		await expect(userResult).toBeVisible();
		await userResult.click();

		await pageSender.waitForURL(/.*\/chat\/[0-9a-f-]+$/);
		classicChatId = pageSender.url().split('/chat/')[1];
		expect(classicChatId).toBeTruthy();

		// Envoi d'un message classique
		const classicText = `Message classique clair ${Date.now()}`;
		await pageSender.locator('form.message-form .rich-chat-input').fill(classicText);
		await pageSender.locator('form.message-form button[type="submit"]').click();
		await expect(pageSender.locator(`.message.sent:has-text("${classicText}")`)).toBeVisible();

		// Clic sur l'en-tête en 1v1 -> redirige vers /chat/[chatId]/infos
		await pageSender.locator('.chat-header a.chat-user-info').click();
		await pageSender.waitForURL(new RegExp(`.*/chat/${classicChatId}/infos$`));

		await expect(pageSender.locator('h1.header-title')).toContainText('Infos de la conversation');
		await expect(pageSender.locator('a.btn-profile:has-text("Voir le profil")')).toBeVisible();
		await expect(pageSender.locator('button:has-text("Supprimer la discussion")')).toBeVisible();
		await expect(pageSender.locator('button:has-text("Bloquer cet utilisateur")')).toBeVisible();
		await expect(pageSender.locator('.encryption-card')).toHaveCount(0);
	});

	test('2. Démarrage d’un chat secret distinct depuis le menu d’actions (...)', async () => {
		await pageSender.goto(`/chat/${classicChatId}`);

		// Ouverture du menu ... dans le header du chat
		await pageSender.locator('.chat-header button[aria-label="Plus d\'options"]').click();
		const startSecretBtn = pageSender.locator(
			'.dropdown-menu button.menu-item:has-text("Démarrer un chat secret")'
		);
		await expect(startSecretBtn).toBeVisible();
		await startSecretBtn.click();

		// Redirection vers un nouveau salon distinct
		await expect(pageSender).not.toHaveURL(new RegExp(`.*/chat/${classicChatId}$`));
		await pageSender.waitForURL(/.*\/chat\/[0-9a-f-]+$/);
		encryptedChatId = pageSender.url().split('/chat/')[1];
		expect(encryptedChatId).toBeTruthy();
		expect(encryptedChatId).not.toBe(classicChatId);

		// Vérification de l'interface du chat chiffré chez l'initiateur
		await expect(pageSender.locator('.chat-header .encrypted-header-badge')).toBeVisible();
		await expect(pageSender.locator('.encrypted-missing-key-banner')).toHaveCount(0);
		await expect(pageSender.locator('.encrypted-share-key-banner')).toBeVisible();
		await expect(pageSender.locator('.encrypted-share-key-banner')).toContainText(
			'Transmettez la clé sur un canal sécurisé'
		);
		await expect(
			pageSender.locator('.encrypted-share-key-banner button.btn-banner-copy-key')
		).toBeVisible();
		// Pas de bouton fichier ni micro dans un chat chiffré
		await expect(
			pageSender.locator('.chat-toolbar button[aria-label="Joindre un fichier"]')
		).toHaveCount(0);
		await expect(
			pageSender.locator('.chat-toolbar button[aria-label="Enregistrer un message vocal"]')
		).toHaveCount(0);

		// Alice envoie un message chiffré
		await pageSender.locator('form.message-form .rich-chat-input').fill(secretMessageText);
		await pageSender.locator('form.message-form button[type="submit"]').click();

		// Alice voit son message déchiffré et le bandeau de partage reste affiché tant que Bob n'a pas répondu
		await expect(
			pageSender.locator(`.message.sent:has-text("${secretMessageText}")`)
		).toBeVisible();
		await expect(pageSender.locator('.encrypted-share-key-banner')).toBeVisible();

		// Dans la boîte de réception d'Alice, les 2 conversations (classique et chiffrée) coexistent
		await pageSender.goto('/chat');
		const rowsWithBob = pageSender.locator(`.contact-row:has-text("${receiver.name}")`);
		await expect(rowsWithBob).toHaveCount(2);
	});

	test('3. Réception côté Bob sans clé : message verrouillé et bandeau d’alerte', async () => {
		await pageReceiver.goto('/chat');

		// Bob voit la conversation chiffrée avec l'aperçu "Message chiffré" (jamais le texte clair)
		const encryptedRow = pageReceiver.locator(
			`.contact-row:has(.encrypted-badge):has-text("${sender.name}")`
		);
		await expect(encryptedRow).toBeVisible();
		await expect(encryptedRow).toContainText('Message chiffré');
		await expect(encryptedRow).not.toContainText(secretMessageText);

		await encryptedRow.locator('a.contact-link').click();
		await pageReceiver.waitForURL(new RegExp(`.*/chat/${encryptedChatId}$`));

		// Le bandeau invitant à ajouter la clé est visible
		const missingKeyBanner = pageReceiver.locator('a.encrypted-missing-key-banner');
		await expect(missingKeyBanner).toBeVisible();
		await expect(missingKeyBanner).toContainText(
			'Le Chat est chiffré, clique ici pour ajouter la clefs de déchiffrement'
		);

		// Le message reçu affiche "Message chiffré"
		await expect(pageReceiver.locator('.message.received .message-locked-text')).toContainText(
			'Message chiffré'
		);
		await expect(pageReceiver.locator('.messages-container')).not.toContainText(secretMessageText);

		// La zone de saisie est verrouillée
		await expect(pageReceiver.locator('form.message-form .rich-chat-input')).toHaveAttribute(
			'contenteditable',
			'false'
		);
		await expect(pageReceiver.locator('form.message-form button[type="submit"]')).toBeDisabled();
	});

	test('4. Partage et ajout de la clé dans /infos puis déchiffrement et réponse', async () => {
		// Alice récupère la clé depuis /chat/[encryptedChatId]/infos
		await pageSender.goto(`/chat/${encryptedChatId}/infos`);
		await expect(pageSender.locator('.encryption-card')).toBeVisible();

		// La clé est masquée par défaut (••••)
		await expect(pageSender.locator('.key-code')).toContainText('••••');
		// Clic sur l'icône d'affichage de la clé
		await pageSender.locator('.secret-key-display button.btn-icon-small').click();
		sharedKeyHex = (await pageSender.locator('.key-code').textContent())?.trim() || '';
		expect(sharedKeyHex).toMatch(/^[0-9a-f]{64}$/);

		// Bob clique sur le bandeau d'alerte pour aller ajouter la clé
		await pageReceiver.locator('a.encrypted-missing-key-banner').click();
		await pageReceiver.waitForURL(new RegExp(`.*/chat/${encryptedChatId}/infos$`));

		await expect(pageReceiver.locator('.key-missing-box')).toBeVisible();
		await pageReceiver.locator('input.key-input').fill(sharedKeyHex);
		await pageReceiver.locator('button.btn-add-key').click();

		await expect(pageReceiver.locator('.alert-success')).toContainText(
			'Clé enregistrée sur cet appareil'
		);

		// Retour à la discussion via le bouton dédié
		await pageReceiver.locator('a.btn-return-chat').click();
		await pageReceiver.waitForURL(new RegExp(`.*/chat/${encryptedChatId}$`));

		// Le bandeau a disparu et le message d'Alice est maintenant déchiffré !
		await expect(pageReceiver.locator('.encrypted-missing-key-banner')).toHaveCount(0);
		await expect(
			pageReceiver.locator(`.message.received:has-text("${secretMessageText}")`)
		).toBeVisible();

		// Bob peut maintenant répondre de manière chiffrée
		await pageReceiver.locator('form.message-form .rich-chat-input').fill(secretReplyText);
		await pageReceiver.locator('form.message-form button[type="submit"]').click();
		await expect(
			pageReceiver.locator(`.message.sent:has-text("${secretReplyText}")`)
		).toBeVisible();

		// Alice voit la réponse déchiffrée de Bob et le bandeau de partage a disparu automatiquement
		await pageSender.goto(`/chat/${encryptedChatId}`);
		await expect(
			pageSender.locator(`.message.received:has-text("${secretReplyText}")`)
		).toBeVisible();
		await expect(pageSender.locator('.encrypted-share-key-banner')).toHaveCount(0);
	});

	test('5. Suppression de la clé sur l’appareil de Bob', async () => {
		await pageReceiver.goto(`/chat/${encryptedChatId}/infos`);
		pageReceiver.once('dialog', (dialog) => dialog.accept());
		await pageReceiver.locator('button.btn-remove-key').click();

		await expect(pageReceiver.locator('.key-missing-box')).toBeVisible();
		await expect(pageReceiver.locator('.alert-success')).toContainText(
			'Clé supprimée de cet appareil'
		);

		// En retournant sur le chat, les messages sont à nouveau verrouillés
		await pageReceiver.goto(`/chat/${encryptedChatId}`);
		await expect(pageReceiver.locator('a.encrypted-missing-key-banner')).toBeVisible();
		await expect(pageReceiver.locator('.message-locked-text')).toHaveCount(2);
		await expect(pageReceiver.locator('.messages-container')).not.toContainText(secretMessageText);
	});

	test('6. Génération d’une nouvelle clé de chiffrement (les anciens messages restent présents mais verrouillés)', async () => {
		await pageSender.goto(`/chat/${encryptedChatId}/infos`);
		pageSender.once('dialog', (dialog) => dialog.accept());
		await pageSender.locator('button.btn-reset').click();

		await expect(pageSender.locator('.alert-success')).toContainText(
			'Nouvelle clé générée sur cet appareil'
		);

		// Vérifier que la nouvelle clé générée est différente de l'ancienne
		await pageSender.locator('.secret-key-display button.btn-icon-small').click();
		const newKeyHex = (await pageSender.locator('.key-code').textContent())?.trim() || '';
		expect(newKeyHex).toMatch(/^[0-9a-f]{64}$/);
		expect(newKeyHex).not.toBe(sharedKeyHex);

		// Les anciens messages ne sont pas supprimés, ils sont verrouillés avec la nouvelle clé et le bandeau de partage réapparaît
		await pageSender.goto(`/chat/${encryptedChatId}`);
		await expect(pageSender.locator('.message')).toHaveCount(2);
		await expect(pageSender.locator('.message-locked-text')).toHaveCount(2);
		await expect(pageSender.locator('.encrypted-share-key-banner')).toBeVisible();
	});
});
