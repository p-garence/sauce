import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const INSTANCE_A = 'http://localhost:4174';
const INSTANCE_B = 'http://localhost:4175';
const DOMAIN_A = 'localhost:4174';
const DOMAIN_B = 'localhost:4175';

async function selectFeedByName(page: Page, feedName: string) {
	const trigger = page.locator('button.feed-selector');
	await trigger.waitFor({ state: 'visible', timeout: 10000 });
	const currentLabel = (await trigger.locator('.feed-selector-label').textContent())?.trim();
	if (currentLabel === feedName) return;
	await trigger.click();
	await page
		.locator('.feed-dropdown .feed-option', {
			has: page.locator('.feed-option-name', { hasText: feedName })
		})
		.first()
		.click();
	await expect(trigger.locator('.feed-selector-label')).toHaveText(feedName, { timeout: 10000 });
}

async function bootstrapAdmin(page: Page, baseUrl: string, username: string, displayName: string) {
	await page.goto(`${baseUrl}/`);
	await expect(page).toHaveURL(/\/admin-setup/);

	await page.fill('input[name="username"]', username);
	await page.fill('input[name="identifier"]', `${username}@test.local`);
	await page.fill('input[name="secretKey"]', 'password123');
	await page.click('button:has-text("Suivant")');
	await page.click('button:has-text("Suivant")');
	await page.click('button:has-text("Suivant")');
	await page.click('button:has-text("Suivant")');
	await page.click('button[type="submit"]');

	await page.waitForURL(/(\/setup|\/flux)/, { timeout: 15000 });

	if (page.url().includes('/setup')) {
		await page.locator('input#name').fill(displayName);
		await page.locator('button:has-text("Suivant")').click();
		await page.locator('button:has-text("Suivant")').click();
		await page.locator('button:has-text("Suivant")').click();
		await page.locator('button:has-text("Terminer")').click();
		await page.waitForURL(/\/flux/, { timeout: 15000 });
	}
}

async function createUserViaInvite(
	adminPage: Page,
	newPage: Page,
	baseUrl: string,
	username: string,
	displayName: string
) {
	// L'admin génère une clé d'invitation dans /parametres -> Parrainage
	await adminPage.goto(`${baseUrl}/parametres`);
	await adminPage.locator('button.tab-btn:has-text("Parrainage")').click();
	const beforeKeys = await adminPage.locator('.key-code').allTextContents();
	await adminPage.locator('button:has-text("+ Générer une clé")').click();
	await expect(adminPage.locator('.key-code')).toHaveCount(beforeKeys.length + 1, {
		timeout: 10000
	});
	const afterKeys = await adminPage.locator('.key-code').allTextContents();
	const inviteKey =
		afterKeys.find((k) => !beforeKeys.includes(k))?.trim() || afterKeys[0]?.trim() || '';
	expect(inviteKey.length).toBeGreaterThan(4);

	// Inscription du nouvel utilisateur via /login -> "J'ai une clé"
	await newPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
	await newPage.click('button:has-text("J\'ai une clé")');
	await newPage.fill('input#inviteKey', inviteKey);
	await newPage.fill('input#username', username);
	await newPage.fill('input#email', `${username}@test.local`);
	await newPage.fill('input#password', 'Password123!');
	await newPage.click('button:has-text("Créer mon compte")');

	await newPage.waitForURL(/(\/setup|\/flux)/, { timeout: 15000 });
	if (newPage.url().includes('/setup')) {
		await newPage.locator('input#name').fill(displayName);
		await newPage.locator('button:has-text("Suivant")').click();
		await newPage.locator('button:has-text("Suivant")').click();
		await newPage.locator('button:has-text("Suivant")').click();
		await newPage.locator('button:has-text("Terminer")').click();
		await newPage.waitForURL(/\/flux/, { timeout: 15000 });
	}
}

test.describe('Fédération inter-instances (Instance A <-> Instance B)', () => {
	let ctxAdminA: BrowserContext;
	let ctxAdminB: BrowserContext;
	let ctxBobPublic: BrowserContext;
	let ctxBobPrivate: BrowserContext;
	let adminA: Page;
	let adminB: Page;
	let bobPublic: Page;
	let bobPrivate: Page;

	const publicPostText = `Post Public Fédéré de Bob ${Date.now()}`;
	const privatePostText = `Post Secret Privé de Bob ${Date.now()}`;
	const federatedEmojiPackName = `Pack Fédéré Bob ${Date.now()}`;
	let proxiedImageUrl: string | null = null;

	test.beforeAll(async ({ browser }) => {
		ctxAdminA = await browser.newContext();
		ctxAdminB = await browser.newContext();
		ctxBobPublic = await browser.newContext();
		ctxBobPrivate = await browser.newContext();

		adminA = await ctxAdminA.newPage();
		adminB = await ctxAdminB.newPage();
		bobPublic = await ctxBobPublic.newPage();
		bobPrivate = await ctxBobPrivate.newPage();
	});

	test.afterAll(async () => {
		await Promise.all([
			ctxAdminA?.close(),
			ctxAdminB?.close(),
			ctxBobPublic?.close(),
			ctxBobPrivate?.close()
		]);
	});

	test('1. Initialisation des 2 instances et vérification des manifestes Ed25519', async ({
		request
	}) => {
		await bootstrapAdmin(adminA, INSTANCE_A, 'admin_a', 'Admin Instance A');
		await bootstrapAdmin(adminB, INSTANCE_B, 'admin_b', 'Admin Instance B');

		const resA = await request.get(`${INSTANCE_A}/.well-known/sauce-instance.json`);
		const resB = await request.get(`${INSTANCE_B}/.well-known/sauce-instance.json`);
		expect(resA.status()).toBe(200);
		expect(resB.status()).toBe(200);

		const manifestA = await resA.json();
		const manifestB = await resB.json();

		expect(manifestA.software).toBe('sauce-social');
		expect(manifestB.software).toBe('sauce-social');
		expect(manifestA.domain).toBe(DOMAIN_A);
		expect(manifestB.domain).toBe(DOMAIN_B);
		expect(manifestA.federationEnabled).toBe(true);
		expect(manifestB.federationEnabled).toBe(true);
		expect(manifestA.publicKey).toContain('BEGIN PUBLIC KEY');
		expect(manifestB.publicKey).toContain('BEGIN PUBLIC KEY');
		expect(manifestA.fingerprint).not.toBe(manifestB.fingerprint);

		// Une requête friend-request non signée doit être rejetée (401/403)
		// (Requête anonyme via `request` isolé pour ne pas envoyer le cookie localhost d'Instance A vers Instance B)
		const denied = await request.post(`${INSTANCE_B}/api/federation/friend-request`, {
			data: { fromDomain: DOMAIN_A }
		});
		expect([401, 403]).toContain(denied.status());
	});

	test('2. Fédération active par défaut (instance publique) & Handshake mutuel Instance Amie via /admin/federation', async () => {
		// Vérifier sur Instance A (fédération active automatiquement en mode public)
		const resFedA = await adminA.goto(`${INSTANCE_A}/admin/federation`);
		const titleA = await adminA
			.locator('h1')
			.first()
			.textContent()
			.catch(() => '');
		expect(
			resFedA?.status(),
			`GET /admin/federation sur A -> status=${resFedA?.status()}, url=${adminA.url()}, h1=${titleA}`
		).toBe(200);
		await expect(adminA).toHaveURL(/\/admin\/federation/);
		await expect(adminA.locator('.status-pill')).toContainText('Fédération active');

		// Vérifier sur Instance B
		const resFedB = await adminB.goto(`${INSTANCE_B}/admin/federation`);
		expect(
			resFedB?.status(),
			`GET /admin/federation sur B -> status=${resFedB?.status()}, url=${adminB.url()}`
		).toBe(200);
		await expect(adminB).toHaveURL(/\/admin\/federation/);
		await expect(adminB.locator('.status-pill')).toContainText('Fédération active');

		// Admin A demande l'amitié à Instance B (localhost:4175)
		await adminA.fill('input[name="domain"]', DOMAIN_B);
		await adminA.locator('button:has-text("Demander l\'amitié")').click();
		await expect(adminA.locator('.alert.alert-success')).toBeVisible({ timeout: 10000 });
		await expect(adminA.locator('body')).toContainText('Demandes envoyées (1)');

		// Admin B recharge /admin/federation et voit la demande entrante de localhost:4174
		await adminB.goto(`${INSTANCE_B}/admin/federation`);
		await expect(adminB.locator('body')).toContainText('Demandes reçues (1)');
		await expect(adminB.locator('body')).toContainText(DOMAIN_A);

		// Admin B accepte la demande -> amitié mutuelle validée !
		await adminB.locator('button:has-text("Accepter")').click();
		await expect(adminB.locator('.alert.alert-success')).toBeVisible({ timeout: 10000 });
		await expect(adminB.locator('body')).toContainText('Instances amies (1)');

		// Admin A recharge /admin/federation -> localhost:4175 est maintenant "Amie"
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await expect(adminA.locator('body')).toContainText('Instances amies (1)');
		await expect(adminA.locator('.badge-ally')).toContainText('Amie');

		// Test du ping depuis Admin A
		await adminA.locator('button:has-text("Tester")').click();
		await expect(adminA.locator('.alert.alert-success')).toContainText('est joignable');
	});

	test('3. Profil public vs privé sur B, synchro annuaire et recherche unifiée sur A', async () => {
		// Créer 2 comptes sur Instance B : un public, un privé
		await createUserViaInvite(adminB, bobPublic, INSTANCE_B, 'bob_public', 'Bob Public');
		await createUserViaInvite(adminB, bobPrivate, INSTANCE_B, 'bob_prive', 'Bob Privé');

		// Bob Privé passe son profil en privé
		await bobPrivate.goto(`${INSTANCE_B}/parametres`);
		await bobPrivate.locator('button:has-text("Vie Privée")').click();
		const publicToggleLabel = bobPrivate
			.locator('label.setting-row:has-text("Profil public")')
			.first();
		const savePromise = bobPrivate.waitForResponse(
			(res) => res.url().includes('updatePrivacyToggles') && res.request().method() === 'POST',
			{ timeout: 10000 }
		);
		await publicToggleLabel.click();
		await savePromise;

		// Bob Public publie un post public avec image
		await bobPublic.goto(`${INSTANCE_B}/publier`);
		const fixtureImg = path.resolve(process.cwd(), 'tests/fixtures/sample.jpg');
		await bobPublic.locator('input[type="file"][accept*="image"]').setInputFiles(fixtureImg);
		const cropModal = bobPublic.locator('.overlay .modal');
		await expect(cropModal).toBeVisible({ timeout: 10000 });
		await cropModal.locator('button.btn.save:has-text("Suivant")').click();
		await expect(cropModal).toBeHidden({ timeout: 10000 });
		await bobPublic.fill('.caption-rich-input', publicPostText);
		await bobPublic.locator('button.btn-publish:has-text("Publier")').click();
		await bobPublic.waitForURL(/\/flux/, { timeout: 15000 });

		// Bob Privé publie un post public (mais profil privé => ne doit JAMAIS fédérer)
		await bobPrivate.goto(`${INSTANCE_B}/publier`);
		await bobPrivate.fill('.text-slide-input', privatePostText);
		await bobPrivate.locator('button:has-text("Publier")').click();
		await bobPrivate.waitForURL(/\/flux/, { timeout: 15000 });

		// Admin A synchronise les annuaires manuellement
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Synchroniser les annuaires maintenant")').click();
		await expect(adminA.locator('.alert.alert-success')).toContainText('Annuaires synchronisés');

		// Recherche unifiée sur Instance A : bob_public@localhost:4175 présent, bob_prive absent !
		const searchRes = await adminA.request.get(`${INSTANCE_A}/api/search-users?q=bob`);
		expect(searchRes.status()).toBe(200);
		const searchJson = (await searchRes.json()) as {
			users: Array<{ username: string; name: string }>;
		};
		const usernames = searchJson.users.map((u) => u.username);
		expect(usernames).toContain(`bob_public@${DOMAIN_B}`);
		expect(usernames).not.toContain(`bob_prive@${DOMAIN_B}`);

		// /admin/users sur A ne doit PAS être pollué par les profils distants
		await adminA.goto(`${INSTANCE_A}/admin/users`);
		await expect(adminA.locator('body')).not.toContainText(`bob_public@${DOMAIN_B}`);
	});

	test('4. Flux "Fédération" (stories, filtres, RAM puis BDD), proxy média avec cache disque et profil distant', async () => {
		// Admin A crée un flux personnalisé source "Fédération"
		await adminA.goto(`${INSTANCE_A}/parametres?tab=feeds`);
		await adminA.locator('button.btn-create:has-text("+ Créer un nouveau flux")').click();
		await adminA.fill('.feed-card.new-feed input[name="name"]', 'Flux Amis Test');
		await adminA
			.locator('.feed-card.new-feed select[name="source"]')
			.selectOption('friends_network');
		// Les stories doivent être cochées par défaut sur un flux Fédération
		await expect(adminA.locator('.feed-card.new-feed input[name="showStories"]')).toBeChecked();
		await adminA.locator('.feed-card.new-feed button[type="submit"]:has-text("Créer")').click();
		const amisCard = adminA.locator('.feed-card:has(h3:has-text("Flux Amis Test"))');
		await expect(amisCard).toBeVisible();
		await expect(amisCard.locator('.badge-federation')).toContainText('Fédération');

		// Ouvrir /flux et sélectionner "Flux Amis Test"
		await adminA.goto(`${INSTANCE_A}/flux`);
		await selectFeedByName(adminA, 'Flux Amis Test');

		// La barre de stories est bien affichée sur le flux Fédération
		await expect(adminA.locator('.stories-bar-container')).toBeVisible();

		// Le post public de Bob Public apparaît avec badge domaine, et le post de Bob Privé est absent
		await expect(adminA.locator('article.post')).toContainText(publicPostText, { timeout: 10000 });
		await expect(adminA.locator('.remote-domain-badge').first()).toContainText(DOMAIN_B);
		await expect(adminA.locator('body')).not.toContainText(privatePostText);

		// Vérifier les filtres backend sur un flux Fédération (type de contenu = Texte uniquement)
		const remoteTextOnlyPost = `Post texte fédéré filtrable ${Date.now()}`;
		await bobPublic.goto(`${INSTANCE_B}/publier`);
		await bobPublic.fill('.text-slide-input', remoteTextOnlyPost);
		await bobPublic.locator('button.btn-publish:has-text("Publier")').click();
		await bobPublic.waitForURL(/\/flux/, { timeout: 15000 });

		await adminA.goto(`${INSTANCE_A}/parametres?tab=feeds`);
		await adminA.locator('button.btn-create:has-text("+ Créer un nouveau flux")').click();
		await adminA.fill('.feed-card.new-feed input[name="name"]', 'Flux Fed Texte');
		await adminA
			.locator('.feed-card.new-feed select[name="source"]')
			.selectOption('friends_network');
		await adminA
			.locator('.feed-card.new-feed select[name="contentTypeFilterMode"]')
			.selectOption('include');
		await adminA.locator('.feed-card.new-feed input[name="contentTypes"][value="text"]').check();
		await adminA.locator('.feed-card.new-feed button[type="submit"]:has-text("Créer")').click();
		await expect(adminA.locator('.feed-card:has(h3:has-text("Flux Fed Texte"))')).toBeVisible();

		// Vider le cache fédération pour forcer le fetch du nouveau post texte sur B
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Vider les caches")').click();
		await expect(adminA.locator('.alert.alert-success')).toContainText('vidés');

		await adminA.goto(`${INSTANCE_A}/flux`);
		await selectFeedByName(adminA, 'Flux Fed Texte');
		await expect(adminA.locator('article.post', { hasText: remoteTextOnlyPost })).toBeVisible({
			timeout: 10000
		});
		// Le post image de Bob Public ne doit PAS apparaître dans le flux Fédération filtré "Texte"
		await expect(adminA.locator('article.post', { hasText: publicPostText })).toHaveCount(0);

		// Revenir sur "Flux Amis Test" pour la suite des vérifications (proxy média, cache DB, profil)
		await selectFeedByName(adminA, 'Flux Amis Test');
		await expect(adminA.locator('article.post', { hasText: publicPostText })).toBeVisible({
			timeout: 10000
		});

		// Vérifier que l'image du post passe par le proxy /api/federation/media et met en cache (MISS -> HIT)
		const remoteImg = adminA.locator('article.post img[src*="/api/federation/media"]').first();
		await expect(remoteImg).toBeVisible();
		proxiedImageUrl = await remoteImg.getAttribute('src');
		expect(proxiedImageUrl).toBeTruthy();

		const proxyRes = await adminA.request.get(`${INSTANCE_A}${proxiedImageUrl}`);
		expect(proxyRes.status()).toBe(200);
		expect(['HIT', 'MISS']).toContain(proxyRes.headers()['x-federation-cache']);

		// Basculer sur la stratégie de cache PostgreSQL ('db') dans /admin/federation
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.selectOption('select[name="feedCacheStrategy"]', 'db');
		await adminA.fill('input[name="feedCacheTtlSeconds"]', '240');
		await adminA.locator('button:has-text("Enregistrer les réglages de cache")').click();
		await expect(adminA.locator('.alert.alert-success')).toContainText('PostgreSQL');

		// Vider les caches puis recharger le flux (alimenté en stratégie DB)
		await adminA.locator('button:has-text("Vider les caches")').click();
		await expect(adminA.locator('.alert.alert-success')).toContainText('vidés');

		await adminA.goto(`${INSTANCE_A}/flux`);
		await selectFeedByName(adminA, 'Flux Amis Test');
		await expect(adminA.locator('article.post', { hasText: publicPostText })).toBeVisible({
			timeout: 10000
		});

		// Consulter le profil distant /profil/bob_public@localhost:4175 (grille + vue liste)
		await adminA.goto(`${INSTANCE_A}/profil/bob_public@${DOMAIN_B}`);
		await expect(adminA.locator('body')).toContainText('Bob Public');
		const gridThumb = adminA.locator('.grid-item img[src*="/api/federation/media"]').first();
		await expect(gridThumb).toBeVisible({ timeout: 10000 });
		await gridThumb.click();
		await expect(adminA.locator('article.post', { hasText: publicPostText })).toBeVisible({
			timeout: 10000
		});
	});

	test('5. Phase 3B : Follow inter-instances & livraison d’un post abonnés uniquement', async () => {
		// Admin A s'abonne à bob_public@localhost:4175 depuis son profil distant
		await adminA.goto(`${INSTANCE_A}/profil/bob_public@${DOMAIN_B}`);
		await adminA.locator('button:has-text("S\'abonner")').first().click();

		// Attendre que FollowRequest -> FollowAccept fasse passer la relation en "Abonné(e)"
		await expect
			.poll(
				async () => {
					await adminA.goto(`${INSTANCE_A}/profil/bob_public@${DOMAIN_B}`);
					return adminA.locator('button:has-text("Abonné")').count();
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBeGreaterThan(0);

		// Bob Public publie un post "Abonnés uniquement" sur Instance B
		const followersPostText = `Post Abonnés Fédéré de Bob ${Date.now()}`;
		await bobPublic.goto(`${INSTANCE_B}/publier`);
		await bobPublic.fill('.text-slide-input', followersPostText);
		const visibilitySelect = bobPublic.locator('select').first();
		await visibilitySelect.selectOption('followers');
		await bobPublic.locator('button:has-text("Publier")').click();
		await bobPublic.waitForURL(/\/flux/, { timeout: 15000 });

		// Le post livré par PostUpsert doit apparaître sur Instance A (flux par défaut / abonnements)
		await expect
			.poll(
				async () => {
					await adminA.goto(`${INSTANCE_A}/flux`);
					const bodyText = await adminA.locator('body').innerText();
					return bodyText.includes(followersPostText);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);
	});

	test('5b. Phase 3B : Post de groupe (« Amis proches ») fédéré, visible dans Chronologique - Fédération et isolé aux seuls destinataires', async ({
		browser
	}) => {
		// 1. Bob Public récupère l'ID local d'admin_a@localhost:4174 sur Instance B
		const searchResB = await bobPublic.request.get(
			`${INSTANCE_B}/api/search-users?q=${encodeURIComponent(`admin_a@${DOMAIN_A}`)}`
		);
		expect(searchResB.status()).toBe(200);
		const searchJsonB = (await searchResB.json()) as {
			users: Array<{ id: string; username: string }>;
		};
		const adminAOnB = searchJsonB.users.find(
			(u) => u.username.toLowerCase() === `admin_a@${DOMAIN_A}`.toLowerCase()
		);
		expect(adminAOnB?.id).toBeTruthy();

		// 2. Bob Public récupère son groupe par défaut (ex: Amis proches) depuis /publier
		await bobPublic.goto(`${INSTANCE_B}/publier`);
		const firstGroupOption = bobPublic.locator('select option[value^="group:"]').first();
		const groupOptionValue = (await firstGroupOption.getAttribute('value')) || '';
		expect(groupOptionValue).toMatch(/^group:[0-9a-f-]+$/);
		const groupId = groupOptionValue.replace('group:', '');

		// 3. Bob Public ajoute admin_a@localhost:4174 dans ce groupe
		const addMemberRes = await bobPublic.request.post(`${INSTANCE_B}/api/groups/members`, {
			data: { targetId: adminAOnB!.id, groupId }
		});
		expect(addMemberRes.status()).toBe(200);

		// 4. Bob Public publie un post réservé à ce groupe
		const groupPostText = `Post Amis Proches Fédéré de Bob ${Date.now()}`;
		await bobPublic.fill('.text-slide-input', groupPostText);
		await bobPublic.locator('select').first().selectOption(groupOptionValue);
		await bobPublic.locator('button:has-text("Publier")').click();
		await bobPublic.waitForURL(/\/flux/, { timeout: 15000 });

		const bobGroupPostEl = bobPublic.locator('article.post', { hasText: groupPostText }).first();
		await expect(bobGroupPostEl).toBeVisible({ timeout: 10000 });
		const bobGroupPostId = (await bobGroupPostEl.getAttribute('id'))?.replace('post-', '') || '';
		expect(bobGroupPostId).toBeTruthy();

		// 5. Admin A (membre du groupe) doit le voir dans "Flux Amis Test" (source = friends_network / Fédération)
		let localGroupPostIdOnA = '';
		await expect
			.poll(
				async () => {
					await adminA.goto(`${INSTANCE_A}/flux`);
					await selectFeedByName(adminA, 'Flux Amis Test');
					const postCard = adminA.locator('article.post', { hasText: groupPostText }).first();
					if ((await postCard.count()) === 0) return false;
					localGroupPostIdOnA = (await postCard.getAttribute('id'))?.replace('post-', '') || '';
					return Boolean(localGroupPostIdOnA);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		// 6. Un autre utilisateur d'Instance A NON membre du groupe NE doit PAS pouvoir le voir
		const ctxOutsider = await browser.newContext();
		const outsiderA = await ctxOutsider.newPage();
		await createUserViaInvite(
			adminA,
			outsiderA,
			INSTANCE_A,
			'alice_hors_groupe',
			'Alice Hors Groupe'
		);

		await outsiderA.goto(`${INSTANCE_A}/flux`);
		await expect(outsiderA.locator('article.post', { hasText: groupPostText })).toHaveCount(0);

		const directApiRes = await outsiderA.request.get(
			`${INSTANCE_A}/api/posts/${localGroupPostIdOnA}`
		);
		expect(directApiRes.status()).toBe(404);
		await ctxOutsider.close();

		// 7. Si Bob passe le post en "private", PostDelete le retire immédiatement sur Instance A
		const patchVisRes = await bobPublic.request.patch(
			`${INSTANCE_B}/api/posts/${bobGroupPostId}/visibility`,
			{ data: { visibility: 'private' } }
		);
		expect(patchVisRes.status()).toBe(200);

		await expect
			.poll(
				async () => {
					const checkRes = await adminA.request.get(
						`${INSTANCE_A}/api/posts/${localGroupPostIdOnA}`
					);
					return checkRes.status();
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(404);
	});

	test('6. Phase 3C : Like & Commentaire distant + révocation/restauration au passage en privé', async () => {
		const remoteCommentText = `Bravo depuis Instance A ${Date.now()}`;

		// Ouvrir le flux sur A et commenter le post fédéré matérialisé de Bob Public
		await adminA.goto(`${INSTANCE_A}/flux`);
		const bobPostCard = adminA
			.locator('article.post', { hasText: 'Post Abonnés Fédéré de Bob' })
			.first();
		await expect(bobPostCard).toBeVisible({ timeout: 10000 });

		// Like optimiste -> propage LikePost vers Instance B
		const likeBtn = bobPostCard.locator('.like-button-group button.action-btn');
		await likeBtn.click();
		await expect(likeBtn).toHaveClass(/active/);

		// Ouvrir la section commentaires inline et publier un commentaire
		await bobPostCard.locator('button[aria-label^="Commentaires"]').click();
		const commentSectionA = bobPostCard.locator('.comment-section');
		await expect(commentSectionA).toBeVisible();
		await commentSectionA.locator('[id^="comment-input-"]').fill(remoteCommentText);
		await commentSectionA.locator('button[type="submit"]:has-text("Publier")').click();
		await expect(commentSectionA).toContainText(remoteCommentText, { timeout: 10000 });

		// Vérifier que Bob Public reçoit bien le commentaire sur Instance B
		await expect
			.poll(
				async () => {
					await bobPublic.goto(`${INSTANCE_B}/flux`);
					const postCardB = bobPublic
						.locator('article.post', { hasText: 'Post Abonnés Fédéré de Bob' })
						.first();
					if ((await postCardB.count()) === 0) return false;
					await postCardB.locator('button[aria-label^="Commentaires"]').click();
					const sectionB = postCardB.locator('.comment-section');
					await expect(sectionB).toBeVisible({ timeout: 5000 });
					const text = await sectionB.innerText();
					return text.includes(remoteCommentText);
				},
				{ timeout: 15000, intervals: [1000] }
			)
			.toBe(true);

		// Admin A passe en profil privé -> le commentaire est retiré d'Instance B mais conservé en local
		await adminA.goto(`${INSTANCE_A}/parametres?tab=privacy`);
		const toggleA = adminA.locator('label.setting-row:has-text("Profil public")').first();
		const privSave = adminA.waitForResponse(
			(r) => r.url().includes('updatePrivacyToggles') && r.request().method() === 'POST',
			{ timeout: 10000 }
		);
		await toggleA.click();
		await privSave;

		// Vérifier qu'en repassant en public, l'option de restauration apparaît
		const pubSave = adminA.waitForResponse(
			(r) => r.url().includes('updatePrivacyToggles') && r.request().method() === 'POST',
			{ timeout: 10000 }
		);
		await toggleA.click();
		await pubSave;
		await adminA.reload();
		await expect(
			adminA.locator('button:has-text("Republier mes anciens commentaires")')
		).toBeVisible({ timeout: 10000 });
	});

	test('7. Phase 3D : DM texte inter-instances, édition/suppression et chat secret E2EE', async () => {
		const dmText = `Salut Bob depuis Instance A ${Date.now()}`;
		const dmEditedText = `Salut Bob (édité) ${Date.now()}`;
		const dmToDeleteText = `Message temporaire à supprimer ${Date.now()}`;
		const secretE2eeText = `Top secret chiffré inter-instances ${Date.now()}`;

		await adminA.goto(`${INSTANCE_A}/profil/bob_public@${DOMAIN_B}`);
		await adminA.locator('a:has-text("Message")').first().click();
		await adminA.waitForURL(/\/chat\//, { timeout: 15000 });
		const classicChatUrlA = adminA.url();

		// Les boutons de pièce jointe et de vocal sont désormais disponibles sur un DM distant non chiffré
		await expect(
			adminA.locator('.chat-toolbar button[aria-label="Joindre un fichier"]')
		).toBeVisible();
		await expect(
			adminA.locator('.chat-toolbar button[aria-label="Enregistrer un message vocal"]')
		).toBeVisible();

		const msgInput = adminA.locator('form.message-form .rich-chat-input');
		await msgInput.fill(dmText);
		await adminA.locator('form.message-form button[type="submit"]').click();
		await expect(adminA.locator(`.message.sent:has-text("${dmText}")`)).toBeVisible({
			timeout: 10000
		});

		// Vérifier que Bob Public reçoit le DM sur Instance B
		await expect
			.poll(
				async () => {
					await bobPublic.goto(`${INSTANCE_B}/chat`);
					if ((await bobPublic.locator('.contact-row a.contact-link').count()) === 0) {
						const invitationsTab = bobPublic.locator('button.tab:has-text("Invitations")');
						if ((await invitationsTab.count()) > 0) {
							await invitationsTab.click();
						}
					}
					const link = bobPublic.locator('.contact-row a.contact-link').first();
					if ((await link.count()) === 0) return false;
					await link.click();
					await bobPublic.waitForURL(/\/chat\//, { timeout: 10000 });
					const bodyText = await bobPublic.locator('body').innerText();
					return bodyText.includes(dmText);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);
		const classicChatUrlB = bobPublic.url();

		// Édition du DM depuis Instance A -> propagée vers Instance B (DirectMessageUpdate)
		const sentBubble = adminA.locator(`.message.sent:has-text("${dmText}")`).first();
		await sentBubble.hover();
		await sentBubble.locator('.message-action-menu button[aria-label="Plus d\'options"]').click();
		await adminA.locator('.dropdown-menu button.menu-item:has-text("Modifier")').click();
		const editingBubble = adminA.locator('.message.sent.editing').first();
		await editingBubble.locator('.inline-edit-box .edit-textarea').fill(dmEditedText);
		await editingBubble.locator('.inline-edit-box button.btn-save-edit').click();
		await expect(adminA.locator(`.message.sent:has-text("${dmEditedText}")`)).toBeVisible({
			timeout: 10000
		});

		await expect
			.poll(
				async () => {
					await bobPublic.goto(classicChatUrlB);
					const text = await bobPublic.locator('.messages-container').innerText();
					return text.includes(dmEditedText);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		// Suppression d'un DM depuis Instance A -> propagée vers Instance B (DirectMessageDelete)
		await msgInput.fill(dmToDeleteText);
		await adminA.locator('form.message-form button[type="submit"]').click();
		const delBubble = adminA.locator(`.message.sent:has-text("${dmToDeleteText}")`).first();
		await expect(delBubble).toBeVisible({ timeout: 10000 });

		await expect
			.poll(
				async () => {
					await bobPublic.goto(classicChatUrlB);
					return (await bobPublic.locator('.messages-container').innerText()).includes(
						dmToDeleteText
					);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		adminA.once('dialog', (dialog) => dialog.accept());
		await delBubble.hover();
		await delBubble.locator('.message-action-menu button[aria-label="Plus d\'options"]').click();
		await adminA.locator('.dropdown-menu button.menu-item:has-text("Supprimer")').click();

		await expect
			.poll(
				async () => {
					await bobPublic.goto(classicChatUrlB);
					const text = await bobPublic.locator('.messages-container').innerText();
					return !text.includes(dmToDeleteText) && text.includes('Message supprimé');
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		// Discussion chiffrée E2EE inter-instances avec partage manuel de clé hors bande
		await adminA.goto(classicChatUrlA);
		await adminA.locator('.chat-header button[aria-label="Plus d\'options"]').click();
		await adminA
			.locator('.dropdown-menu button.menu-item:has-text("Démarrer un chat secret")')
			.click();
		await expect(adminA).not.toHaveURL(classicChatUrlA);
		await adminA.waitForURL(/\/chat\/[0-9a-f-]+$/, { timeout: 10000 });
		const encChatIdA = adminA.url().split('/chat/')[1];

		await adminA.locator('form.message-form .rich-chat-input').fill(secretE2eeText);
		await adminA.locator('form.message-form button[type="submit"]').click();
		await expect(adminA.locator(`.message.sent:has-text("${secretE2eeText}")`)).toBeVisible({
			timeout: 10000
		});

		// Admin A récupère la clé hexadécimale de 64 caractères dans /infos
		await adminA.goto(`${INSTANCE_A}/chat/${encChatIdA}/infos`);
		await adminA.locator('.secret-key-display button.btn-icon-small').click();
		const sharedKeyHex = (await adminA.locator('.key-code').textContent())?.trim() || '';
		expect(sharedKeyHex).toMatch(/^[0-9a-f]{64}$/);

		// Bob Public voit le salon chiffré verrouillé (sans jamais voir le clair), saisit la clé et déchiffre !
		await expect
			.poll(
				async () => {
					await bobPublic.goto(`${INSTANCE_B}/chat`);
					return bobPublic.locator('.contact-row:has(.encrypted-badge)').count();
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBeGreaterThan(0);

		const encRowB = bobPublic.locator('.contact-row:has(.encrypted-badge)').first();
		await expect(encRowB).not.toContainText(secretE2eeText);
		await encRowB.locator('a.contact-link').click();
		await bobPublic.waitForURL(/\/chat\/[0-9a-f-]+$/, { timeout: 10000 });
		await expect(bobPublic.locator('.messages-container')).not.toContainText(secretE2eeText);

		await bobPublic.locator('a.encrypted-missing-key-banner').click();
		await bobPublic.waitForURL(/\/infos$/, { timeout: 10000 });
		await bobPublic.locator('input.key-input').fill(sharedKeyHex);
		await bobPublic.locator('button.btn-add-key').click();
		await bobPublic.locator('a.btn-return-chat').click();
		await expect(bobPublic.locator(`.message.received:has-text("${secretE2eeText}")`)).toBeVisible({
			timeout: 10000
		});
	});

	test('7bis. Fédération des Asset Packs : partage, proxy média, sauvegarde/activation/like distant', async () => {
		// 1. Bob Public crée un pack d'émojis sur Instance B et le publie dans un post public
		await bobPublic.goto(`${INSTANCE_B}/parametres?tab=emojis`);
		await expect(bobPublic.locator('h2:has-text("Créer une collection d\'emojis")')).toBeVisible({
			timeout: 10000
		});

		await bobPublic.fill('#emoji_set_name', federatedEmojiPackName);
		await bobPublic.fill('#emoji_set_desc', 'Pack partagé entre instances');
		const samplePngPath = path.join(process.cwd(), 'tests/fixtures/sample.png');
		await bobPublic
			.locator('.emojis-management-section input[type="file"]')
			.setInputFiles(samplePngPath);
		await expect(bobPublic.locator('.emoji-card')).toBeVisible({ timeout: 10000 });
		await bobPublic.locator('button.btn-save-collection').click();

		const bobPackCard = bobPublic.locator(
			`.pack-card:has(.pack-title:has-text("${federatedEmojiPackName}"))`
		);
		await expect(bobPackCard).toBeVisible({ timeout: 10000 });

		await bobPackCard.locator('button.btn-pack-publish:has-text("Publier")').click();
		await expect(bobPublic).toHaveURL(/\/publier\?packId=/);
		await expect(bobPublic.locator('.attached-card')).toContainText(federatedEmojiPackName);
		await bobPublic.locator('button.btn-publish').click();
		await expect(bobPublic).toHaveURL(/\/flux/, { timeout: 15000 });

		// 2. Admin A (abonné à Bob Public) reçoit le PostUpsert avec attachedPack et aperçu proxifié
		await expect
			.poll(
				async () => {
					await adminA.goto(`${INSTANCE_A}/flux`);
					const card = adminA.locator(
						`.asset-post-card:has(.asset-post-title:has-text("${federatedEmojiPackName}"))`
					);
					return (await card.count()) > 0;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		const remotePackCard = adminA
			.locator(`.asset-post-card:has(.asset-post-title:has-text("${federatedEmojiPackName}"))`)
			.first();
		const previewSrc = await remotePackCard
			.locator('.asset-preview-img')
			.first()
			.getAttribute('src');
		expect(previewSrc).toContain('/api/federation/media?');

		// Vérifier que le proxy média sert bien l'image du pack publié (HTTP 200)
		const proxyRes = await adminA.request.get(`${INSTANCE_A}${previewSrc}`);
		expect(proxyRes.status()).toBe(200);

		// 3. Admin A aime, sauvegarde et active le pack distant depuis la carte du flux
		const likeBtn = remotePackCard.locator('button.btn-asset-like');
		await likeBtn.click();
		await expect(likeBtn).toContainText('1');

		// 3bis. Vérifier la propagation fédérée AssetPackLike sur Instance B
		await expect
			.poll(
				async () => {
					const res = await bobPublic.request.get(`${INSTANCE_B}/api/asset-packs/emoji`);
					if (res.status() !== 200) return 0;
					const data = (await res.json()) as {
						owned: Array<{ name: string; likesCount: number }>;
					};
					return data.owned.find((p) => p.name === federatedEmojiPackName)?.likesCount ?? 0;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBeGreaterThanOrEqual(1);

		await remotePackCard.locator('button.btn-asset-save').click();
		await expect(remotePackCard.locator('button.btn-asset-save')).toContainText(
			'Dans la bibliothèque'
		);

		await remotePackCard.locator('button.btn-asset-activate').click();
		await expect(remotePackCard.locator('button.btn-asset-deactivate')).toBeVisible();

		// 4. Vérifier que le pack distant apparaît dans l'onglet "Sauvegardés" des paramètres d'Admin A
		await adminA.goto(`${INSTANCE_A}/parametres?tab=emojis`);
		const libRes = await adminA.request.get(`${INSTANCE_A}/api/asset-packs/emoji`);
		expect(libRes.status()).toBe(200);
		const libData = (await libRes.json()) as {
			saved: Array<{ name: string; sourceDomain: string | null }>;
		};
		expect(
			libData.saved.some((p) => p.name === federatedEmojiPackName && p.sourceDomain === DOMAIN_B)
		).toBe(true);
	});

	test('7bis-stories. Stories fédérées : livraison StoryUpsert, proxy média, StoryLike et StoryDelete', async () => {
		const samplePngPath = path.join(process.cwd(), 'tests/fixtures/sample.png');
		const sampleBuffer = fs.readFileSync(samplePngPath);
		const storyCaption = 'Story fédérée de Bob';

		// 1. Bob publie une story `followers` sur Instance B
		const createRes = await bobPublic.request.post(`${INSTANCE_B}/api/stories`, {
			headers: { Origin: INSTANCE_B },
			multipart: {
				file: {
					name: 'sample.png',
					mimeType: 'image/png',
					buffer: sampleBuffer
				},
				caption: storyCaption,
				visibility: 'followers',
				duration: '24h'
			}
		});
		expect(createRes.status()).toBe(200);
		const createdJson = (await createRes.json()) as {
			success: boolean;
			story: { id: string };
		};
		expect(createdJson.success).toBe(true);
		const bobStoryId = createdJson.story.id;

		// 2. Admin A (abonné à Bob) reçoit la story fédérée avec un média proxifié
		type StoryFeedResponse = {
			success: boolean;
			bundles: Array<{
				stories: Array<{
					id: string;
					caption: string | null;
					mediaUrl: string;
					likesCount: number;
				}>;
			}>;
		};
		let remoteStory: { id: string; mediaUrl: string } | null = null;
		await expect
			.poll(
				async () => {
					const res = await adminA.request.get(`${INSTANCE_A}/api/stories`);
					if (res.status() !== 200) return false;
					const data = (await res.json()) as StoryFeedResponse;
					for (const bundle of data.bundles) {
						const found = bundle.stories.find((s) => s.caption === storyCaption);
						if (found) {
							remoteStory = { id: found.id, mediaUrl: found.mediaUrl };
							return true;
						}
					}
					return false;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		expect(remoteStory).not.toBeNull();
		expect(remoteStory!.mediaUrl).toContain('/api/federation/media?');

		// 3. Le proxy média sert bien le média de la story `followers` (HTTP 200)
		const proxyRes = await adminA.request.get(`${INSTANCE_A}${remoteStory!.mediaUrl}`);
		expect(proxyRes.status()).toBe(200);

		// 4. Admin A aime la story distante -> propagation StoryLike vers Instance B
		const likeRes = await adminA.request.post(`${INSTANCE_A}/api/stories/${remoteStory!.id}/like`, {
			data: { action: 'like' }
		});
		expect(likeRes.status()).toBe(200);

		await expect
			.poll(
				async () => {
					const res = await bobPublic.request.get(`${INSTANCE_B}/api/stories`);
					if (res.status() !== 200) return 0;
					const data = (await res.json()) as StoryFeedResponse;
					for (const bundle of data.bundles) {
						const found = bundle.stories.find((s) => s.id === bobStoryId);
						if (found) return found.likesCount;
					}
					return 0;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBeGreaterThanOrEqual(1);

		// 5. Bob supprime la story -> propagation StoryDelete vers Instance A
		const deleteRes = await bobPublic.request.delete(`${INSTANCE_B}/api/stories/${bobStoryId}`, {
			headers: { Origin: INSTANCE_B }
		});
		expect(deleteRes.status()).toBe(200);

		await expect
			.poll(
				async () => {
					const res = await adminA.request.get(`${INSTANCE_A}/api/stories`);
					if (res.status() !== 200) return true;
					const data = (await res.json()) as StoryFeedResponse;
					return data.bundles.some((b) => b.stories.some((s) => s.caption === storyCaption));
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(false);

		// 6. Story de groupe (`visibility: 'group'`) + révocation dynamique au retrait du membre distant
		const searchResB = await bobPublic.request.get(
			`${INSTANCE_B}/api/search-users?q=${encodeURIComponent(`admin_a@${DOMAIN_A}`)}`
		);
		expect(searchResB.status()).toBe(200);
		const searchJsonB = (await searchResB.json()) as {
			users: Array<{ id: string; username: string }>;
		};
		const adminAOnB = searchJsonB.users.find(
			(u) => u.username.toLowerCase() === `admin_a@${DOMAIN_A}`.toLowerCase()
		);
		expect(adminAOnB?.id).toBeTruthy();

		const membershipsRes = await bobPublic.request.get(
			`${INSTANCE_B}/api/groups/members?targetId=${encodeURIComponent(adminAOnB!.id)}`
		);
		expect(membershipsRes.status()).toBe(200);
		const groupIds = (await membershipsRes.json()) as string[];
		expect(groupIds.length).toBeGreaterThan(0);
		const groupId = groupIds[0];

		const groupStoryCaption = 'Story Amis Proches Fédérée de Bob';
		const createGroupStoryRes = await bobPublic.request.post(`${INSTANCE_B}/api/stories`, {
			headers: { Origin: INSTANCE_B },
			multipart: {
				file: {
					name: 'sample.png',
					mimeType: 'image/png',
					buffer: sampleBuffer
				},
				caption: groupStoryCaption,
				visibility: 'group',
				groupId,
				duration: '24h'
			}
		});
		expect(createGroupStoryRes.status()).toBe(200);

		let remoteGroupStoryUrl: string | null = null;
		await expect
			.poll(
				async () => {
					const res = await adminA.request.get(`${INSTANCE_A}/api/stories`);
					if (res.status() !== 200) return false;
					const data = (await res.json()) as StoryFeedResponse;
					for (const bundle of data.bundles) {
						const found = bundle.stories.find((s) => s.caption === groupStoryCaption);
						if (found) {
							remoteGroupStoryUrl = found.mediaUrl;
							return true;
						}
					}
					return false;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		expect(remoteGroupStoryUrl).toContain('/api/federation/media?');
		const groupStoryProxyRes = await adminA.request.get(`${INSTANCE_A}${remoteGroupStoryUrl}`);
		expect(groupStoryProxyRes.status()).toBe(200);

		// Retirer admin_a@DOMAIN_A du groupe -> la story de groupe est immédiatement révoquée sur Instance A
		const removeMemberRes = await bobPublic.request.delete(`${INSTANCE_B}/api/groups/members`, {
			data: { targetId: adminAOnB!.id, groupId }
		});
		expect(removeMemberRes.status()).toBe(200);

		await expect
			.poll(
				async () => {
					const res = await adminA.request.get(`${INSTANCE_A}/api/stories`);
					if (res.status() !== 200) return true;
					const data = (await res.json()) as StoryFeedResponse;
					return data.bundles.some((b) => b.stories.some((s) => s.caption === groupStoryCaption));
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(false);
	});

	test('7bis-group-chat. Chat de groupe inter-instances : médias proxifiés, message et admin distant', async () => {
		const samplePngPath = path.join(process.cwd(), 'tests/fixtures/sample.png');
		const initialGroupName = 'Groupe Fédéré Test';
		const renamedGroupName = 'Groupe Renommé par Admin Distant';
		const groupMsgWithMedia = `Salut le groupe fédéré ${Date.now()}`;
		const bobReplyText = `Réponse de Bob admin distant ${Date.now()}`;

		// 1. Admin A crée un groupe avec bob_public@DOMAIN_B
		const createGroupRes = await adminA.request.post(`${INSTANCE_A}/api/chat/group/create`, {
			data: {
				name: initialGroupName,
				usernames: [`bob_public@${DOMAIN_B}`],
				isEncrypted: false
			}
		});
		expect(createGroupRes.status()).toBe(200);
		const createGroupJson = (await createGroupRes.json()) as { chatId: string };
		const chatIdOnA = createGroupJson.chatId;
		expect(chatIdOnA).toBeTruthy();

		// 2. Admin A envoie un message avec image attachée dans ce groupe
		await adminA.goto(`${INSTANCE_A}/chat/${chatIdOnA}`);
		await adminA
			.locator('form.message-form input[type="file"]')
			.first()
			.setInputFiles(samplePngPath);
		await adminA.locator('form.message-form .rich-chat-input').fill(groupMsgWithMedia);
		await adminA.locator('form.message-form button[type="submit"]').click();
		await expect(adminA.locator(`.message:has-text("${groupMsgWithMedia}")`)).toBeVisible({
			timeout: 10000
		});

		// 3. Bob Public reçoit le salon + le message + l'image proxifiée (HTTP 200) sur Instance B
		await expect
			.poll(
				async () => {
					await bobPublic.goto(`${INSTANCE_B}/chat`);
					return (await bobPublic.locator(`a:has-text("${initialGroupName}")`).count()) > 0;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		await bobPublic.locator(`a:has-text("${initialGroupName}")`).first().click();
		await expect(bobPublic).toHaveURL(/\/chat\/[0-9a-f-]+/, { timeout: 10000 });
		const chatIdOnB = new URL(bobPublic.url()).pathname.split('/').pop()!;

		await expect(bobPublic.locator(`.message:has-text("${groupMsgWithMedia}")`)).toBeVisible({
			timeout: 15000
		});
		const proxiedImgSrc = await bobPublic
			.locator(`.message:has-text("${groupMsgWithMedia}") img[src*="/api/federation/media"]`)
			.first()
			.getAttribute('src');
		expect(proxiedImgSrc).toContain('/api/federation/media?');
		const mediaProxyRes = await bobPublic.request.get(`${INSTANCE_B}${proxiedImgSrc}`);
		expect(mediaProxyRes.status()).toBe(200);

		// 4. Admin A promeut bob_public@DOMAIN_B en administrateur du groupe
		await adminA.goto(`${INSTANCE_A}/chat/${chatIdOnA}/infos`);
		const bobRow = adminA.locator('.member-item', { hasText: 'Bob' }).first();
		adminA.once('dialog', (dialog) => dialog.accept());
		await bobRow.locator('button:has-text("Nommer Admin")').click();
		await expect(bobRow.locator('.badge.admin')).toBeVisible({ timeout: 10000 });

		// 5. Bob Public (admin distant sur Instance B) renomme le groupe et envoie un message
		await expect
			.poll(
				async () => {
					await bobPublic.goto(`${INSTANCE_B}/chat/${chatIdOnB}/infos`);
					return (await bobPublic.locator('button.btn-edit').count()) > 0;
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);

		await bobPublic.locator('button.btn-edit').click();
		await bobPublic.locator('form.edit-group-form input[name="name"]').fill(renamedGroupName);
		await bobPublic.locator('form.edit-group-form button[type="submit"]').click();
		await expect(bobPublic.locator('.chat-name')).toContainText(renamedGroupName, {
			timeout: 10000
		});

		await bobPublic.goto(`${INSTANCE_B}/chat/${chatIdOnB}`);
		await bobPublic.locator('form.message-form .rich-chat-input').fill(bobReplyText);
		await bobPublic.locator('form.message-form button[type="submit"]').click();
		await expect(bobPublic.locator(`.message:has-text("${bobReplyText}")`)).toBeVisible({
			timeout: 10000
		});

		// 6. Admin A voit le nouveau nom du groupe et la réponse de Bob sur Instance A
		await expect
			.poll(
				async () => {
					await adminA.goto(`${INSTANCE_A}/chat/${chatIdOnA}`);
					const bodyText = await adminA.locator('body').innerText();
					return bodyText.includes(renamedGroupName) && bodyText.includes(bobReplyText);
				},
				{ timeout: 15000, intervals: [500, 1000] }
			)
			.toBe(true);
	});

	test('7ter. Phase 4 : Onglet Instance, Archive portable (.tar.gz) et Migration fédérée AccountMoved', async ({
		browser
	}) => {
		// 1. Vérifier l'onglet Paramètres > Instance (statut + instances amies)
		await bobPublic.goto(`${INSTANCE_B}/parametres?tab=instance`);
		await expect(bobPublic.locator('body')).toContainText('Informations sur cette instance', {
			timeout: 10000
		});
		await expect(bobPublic.locator('body')).toContainText(DOMAIN_A);

		// 2. Bob exporte son archive portable (.tar.gz) depuis Instance B
		const exportRes = await bobPublic.request.get(`${INSTANCE_B}/api/account/export`);
		expect(exportRes.status()).toBe(200);
		const archiveBuffer = await exportRes.body();
		expect(archiveBuffer.byteLength).toBeGreaterThan(100);

		// 3. Création d'un nouveau compte `bob_migre` sur Instance A et import de l'archive (idempotent)
		const ctxBobA = await browser.newContext();
		const bobMigratedA = await ctxBobA.newPage();
		await createUserViaInvite(adminA, bobMigratedA, INSTANCE_A, 'bob_migre', 'Bob Migré');

		const importRes1 = await bobMigratedA.request.post(`${INSTANCE_A}/api/account/import`, {
			headers: { Origin: INSTANCE_A },
			multipart: {
				archive: {
					name: 'bob-export.tar.gz',
					mimeType: 'application/gzip',
					buffer: archiveBuffer
				},
				importProfile: 'true',
				importPosts: 'true',
				importStories: 'true',
				importPacks: 'true',
				importFollowing: 'false'
			}
		});
		expect(importRes1.status()).toBe(200);
		const importJson1 = (await importRes1.json()) as {
			success: boolean;
			report: { importedPosts: number; skippedDuplicatePosts: number; importedPacks: number };
		};
		expect(importJson1.success).toBe(true);
		expect(importJson1.report.importedPosts).toBeGreaterThan(0);

		// 2e import identique -> zéro doublon créé grâce à importedOriginKey
		const importRes2 = await bobMigratedA.request.post(`${INSTANCE_A}/api/account/import`, {
			headers: { Origin: INSTANCE_A },
			multipart: {
				archive: {
					name: 'bob-export.tar.gz',
					mimeType: 'application/gzip',
					buffer: archiveBuffer
				},
				importProfile: 'false',
				importPosts: 'true',
				importStories: 'true',
				importPacks: 'false',
				importFollowing: 'false'
			}
		});
		expect(importRes2.status()).toBe(200);
		const importJson2 = (await importRes2.json()) as {
			report: { importedPosts: number; skippedDuplicatePosts: number };
		};
		expect(importJson2.report.importedPosts).toBe(0);
		expect(importJson2.report.skippedDuplicatePosts).toBeGreaterThan(0);

		// 4. `bob_migre` sur Instance A génère un MoveTargetToken pour `bob_public@DOMAIN_B`
		const tokenRes = await bobMigratedA.request.post(`${INSTANCE_A}/api/account/move/token`, {
			data: { fromHandle: `bob_public@${DOMAIN_B}` }
		});
		expect(tokenRes.status()).toBe(200);
		const tokenJson = (await tokenRes.json()) as { token: string };
		expect(tokenJson.token).toContain('.');

		// 5. `bob_public` sur Instance B pré-vérifie puis exécute la migration vers `bob_migre@DOMAIN_A`
		const previewRes = await bobPublic.request.post(`${INSTANCE_B}/api/account/move/preview`, {
			data: { targetHandle: `bob_migre@${DOMAIN_A}` }
		});
		expect(previewRes.status()).toBe(200);
		const previewJson = (await previewRes.json()) as {
			preview: { canMoveFederated: boolean };
		};
		expect(previewJson.preview.canMoveFederated).toBe(true);

		const execRes = await bobPublic.request.post(`${INSTANCE_B}/api/account/move/execute`, {
			data: {
				targetHandle: `bob_migre@${DOMAIN_A}`,
				moveToken: tokenJson.token,
				password: 'Password123!'
			}
		});
		expect(execRes.status()).toBe(200);

		// 6. Vérifier la bannière de migration sur le profil de Bob sur Instance B
		await bobPublic.goto(`${INSTANCE_B}/profil/bob_public`);
		await expect(bobPublic.locator('.migrated-account-banner')).toContainText(
			`bob_migre@${DOMAIN_A}`
		);

		// 7. Annuler la redirection pour laisser l'état propre pour le test 8
		const cancelRes = await bobPublic.request.post(`${INSTANCE_B}/api/account/move/cancel`, {
			headers: { Origin: INSTANCE_B }
		});
		expect(cancelRes.status()).toBe(200);
		await ctxBobA.close();
	});

	test('8. « Voir sur mon instance » (post & profil), masquer/bloquer distant, résolution à la demande, compteurs/réponses, révocation puis blocage complet', async ({
		browser
	}) => {
		// A. Récupérer l'ID du post public de Bob sur Instance B
		await bobPublic.goto(`${INSTANCE_B}/flux`);
		const bobPublicPostEl = bobPublic.locator('article.post', { hasText: publicPostText }).first();
		const bobPostDomId = await bobPublicPostEl.getAttribute('id');
		const bobRemotePostId = bobPostDomId?.replace('post-', '') || '';
		expect(bobRemotePostId).toBeTruthy();

		// Visiteur non connecté sur Instance B -> voit « Voir sur mon instance » sur le PROFIL public ET sur le POST public
		const guestCtx = await browser.newContext();
		const guestB = await guestCtx.newPage();
		await guestB.goto(`${INSTANCE_B}/profil/bob_public`);
		await expect(guestB.locator('button:has-text("Voir sur mon instance")').first()).toBeVisible({
			timeout: 10000
		});
		await guestB.goto(`${INSTANCE_B}/post/${bobRemotePostId}`);
		await expect(guestB.locator('button:has-text("Voir sur mon instance")').first()).toBeVisible({
			timeout: 10000
		});
		await guestCtx.close();

		// B. Masquer un post distant via son identifiant éphémère `fed:...` puis démasquer,
		// et bloquer/débloquer un utilisateur distant via son handle
		const hideRes = await adminA.request.post(`${INSTANCE_A}/api/posts/hide`, {
			data: { postId: `fed:${DOMAIN_B}:${bobRemotePostId}`, action: 'hide' }
		});
		expect(hideRes.status()).toBe(200);
		const hideJson = (await hideRes.json()) as { success: boolean; materializedPostId?: string };
		expect(hideJson.materializedPostId).toMatch(/^[0-9a-f-]{36}$/);

		await adminA.goto(`${INSTANCE_A}/flux`);
		await selectFeedByName(adminA, 'Flux Amis Test');
		await expect(
			adminA.locator('article.post', { hasText: publicPostText }).filter({ hasText: 'bob_public' })
		).toHaveCount(0);

		await adminA.request.post(`${INSTANCE_A}/api/posts/hide`, {
			data: { postId: hideJson.materializedPostId, action: 'unhide' }
		});

		const blockRes = await adminA.request.post(`${INSTANCE_A}/api/users/block`, {
			data: { targetUsername: `bob_public@${DOMAIN_B}`, action: 'block' }
		});
		expect(blockRes.status()).toBe(200);
		await adminA.goto(`${INSTANCE_A}/flux`);
		await selectFeedByName(adminA, 'Flux Amis Test');
		await expect(
			adminA.locator('article.post', { hasText: publicPostText }).filter({ hasText: 'bob_public' })
		).toHaveCount(0);

		await adminA.request.post(`${INSTANCE_A}/api/users/block`, {
			data: { targetUsername: `bob_public@${DOMAIN_B}`, action: 'unblock' }
		});

		// C. Révocation d'amitié ("Retirer") : l'instance repasse en externe découverte (known)
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Retirer")').click();
		await expect(adminA.locator('.alert.alert-success')).toBeVisible({ timeout: 10000 });
		await expect(adminA.locator('body')).toContainText('Instances amies (0)');
		await expect(adminA.locator('body')).toContainText('Instances externes découvertes (1)');

		await adminB.goto(`${INSTANCE_B}/admin/federation`);
		await expect(adminB.locator('body')).toContainText('Instances amies (0)');

		// D. Nouveau compte `charlie_ext` créé sur Instance B (jamais synchronisé car instances plus amies !)
		const ctxCharlie = await browser.newContext();
		const charliePage = await ctxCharlie.newPage();
		await createUserViaInvite(adminB, charliePage, INSTANCE_B, 'charlie_ext', 'Charlie Externe');

		const charliePostText = `Post Externe Charlie ${Date.now()}`;
		const bobRootComment = `Commentaire racine de Bob ${Date.now()}`;
		const charlieNestedReply = `Réponse imbriquée de Charlie ${Date.now()}`;

		await charliePage.goto(`${INSTANCE_B}/publier`);
		await charliePage.fill('.text-slide-input', charliePostText);
		await charliePage.locator('button:has-text("Publier")').click();
		await charliePage.waitForURL(/\/flux/, { timeout: 15000 });

		const charliePostElB = charliePage
			.locator('article.post', { hasText: charliePostText })
			.first();
		await expect(charliePostElB).toBeVisible({ timeout: 10000 });
		const charliePostIdB = (await charliePostElB.getAttribute('id'))?.replace('post-', '') || '';
		expect(charliePostIdB).toBeTruthy();

		// Sur Instance B : Bob like le post de Charlie (1 like), poste un commentaire racine, et Charlie y répond
		await bobPublic.request.post(`${INSTANCE_B}/api/like`, {
			data: { postId: charliePostIdB, action: 'like' }
		});
		const rootCommentRes = await bobPublic.request.post(`${INSTANCE_B}/api/comments`, {
			data: { postId: charliePostIdB, content: bobRootComment }
		});
		expect(rootCommentRes.status()).toBe(200);
		const rootCommentJson = (await rootCommentRes.json()) as { id: string };

		const replyRes = await charliePage.request.post(`${INSTANCE_B}/api/comments`, {
			data: { postId: charliePostIdB, content: charlieNestedReply, parentId: rootCommentJson.id }
		});
		expect(replyRes.status()).toBe(200);
		await ctxCharlie.close();

		// Navigation manuelle sur Instance A vers `/profil/charlie_ext@localhost:4175` (instance non amie, non bannie) -> résolu à la volée sans 404 !
		const charlieProfileRes = await adminA.goto(`${INSTANCE_A}/profil/charlie_ext@${DOMAIN_B}`);
		expect(charlieProfileRes?.status()).toBe(200);
		await expect(adminA.locator('body')).toContainText('Charlie Externe');
		await expect(adminA.locator('.grid-item').first()).toContainText(charliePostText, {
			timeout: 10000
		});

		// Matérialisation via `/post/remote` -> conserve le compteur de like (1) ET les commentaires + réponse imbriquée !
		await adminA.goto(
			`${INSTANCE_A}/post/remote?domain=${encodeURIComponent(DOMAIN_B)}&id=${encodeURIComponent(charliePostIdB)}`
		);
		await adminA.waitForURL(new RegExp(`^${INSTANCE_A}/post/[0-9a-f-]{36}$`), { timeout: 15000 });
		const matPostCard = adminA.locator('article.post').first();
		await expect(matPostCard).toContainText(charliePostText);
		await expect(matPostCard.locator('.like-button-group')).toContainText('1');

		await matPostCard.locator('button[aria-label^="Commentaires"]').click();
		const matComments = matPostCard.locator('.comment-section');
		await expect(matComments).toContainText(bobRootComment, { timeout: 10000 });
		const toggleReplies = matComments.locator('.toggle-replies-btn').first();
		if ((await toggleReplies.count()) > 0) {
			await toggleReplies.click();
		}
		await expect(matComments).toContainText(charlieNestedReply, { timeout: 10000 });

		// E. Blocage complet ("Bloquer" / defederation) : purge totale des profils, relations et rejet 403 du proxy média
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Bloquer")').first().click();
		await expect(adminA.locator('.alert.alert-success')).toBeVisible({ timeout: 10000 });
		await expect(adminA.locator('body')).toContainText('Instances bloquées (1)');

		const blockedProfileRes = await adminA.goto(`${INSTANCE_A}/profil/charlie_ext@${DOMAIN_B}`);
		expect(blockedProfileRes?.status()).toBe(404);

		if (proxiedImageUrl) {
			const blockedProxy = await adminA.request.get(`${INSTANCE_A}${proxiedImageUrl}`);
			expect(blockedProxy.status()).toBe(403);
		}

		// Le pack distant de l'instance bloquée doit également avoir été purgé
		const libAfterBlockRes = await adminA.request.get(`${INSTANCE_A}/api/asset-packs/emoji`);
		expect(libAfterBlockRes.status()).toBe(200);
		const libAfterBlock = (await libAfterBlockRes.json()) as {
			saved: Array<{ name: string; sourceDomain: string | null }>;
		};
		expect(libAfterBlock.saved.some((p) => p.sourceDomain === DOMAIN_B)).toBe(false);

		// Vérifier que l'onglet Paramètres > Instance affiche désormais DOMAIN_B comme bannie
		// et que le pré-check de migration vers une instance bannie renvoie canMoveFederated=false
		await adminA.goto(`${INSTANCE_A}/parametres?tab=instance`);
		await expect(adminA.locator('.banned-list')).toContainText(DOMAIN_B);

		const bannedPreviewRes = await adminA.request.post(`${INSTANCE_A}/api/account/move/preview`, {
			data: { targetHandle: `bob_public@${DOMAIN_B}` }
		});
		expect(bannedPreviewRes.status()).toBe(200);
		const bannedPreview = (await bannedPreviewRes.json()) as {
			preview: { canMoveFederated: boolean; reason: string };
		};
		expect(bannedPreview.preview.canMoveFederated).toBe(false);
		expect(bannedPreview.preview.reason).toBe('target_banned');
	});
});
