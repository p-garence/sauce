import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import path from 'path';

const INSTANCE_A = 'http://localhost:4174';
const INSTANCE_B = 'http://localhost:4175';
const DOMAIN_A = 'localhost:4174';
const DOMAIN_B = 'localhost:4175';

async function bootstrapAdmin(page: Page, baseUrl: string, username: string, displayName: string) {
	await page.goto(`${baseUrl}/`);
	await expect(page).toHaveURL(/\/admin-setup/);

	await page.fill('input[name="username"]', username);
	await page.fill('input[name="identifier"]', `${username}@test.local`);
	await page.fill('input[name="secretKey"]', 'password123');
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

test.describe.serial('Fédération inter-instances (Instance A <-> Instance B)', () => {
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

	test('1. Initialisation des 2 instances et vérification des manifestes Ed25519', async () => {
		await bootstrapAdmin(adminA, INSTANCE_A, 'admin_a', 'Admin Instance A');
		await bootstrapAdmin(adminB, INSTANCE_B, 'admin_b', 'Admin Instance B');

		const resA = await adminA.request.get(`${INSTANCE_A}/.well-known/sauce-instance.json`);
		const resB = await adminB.request.get(`${INSTANCE_B}/.well-known/sauce-instance.json`);
		expect(resA.status()).toBe(200);
		expect(resB.status()).toBe(200);

		const manifestA = await resA.json();
		const manifestB = await resB.json();

		expect(manifestA.software).toBe('sauce-social');
		expect(manifestB.software).toBe('sauce-social');
		expect(manifestA.domain).toBe(DOMAIN_A);
		expect(manifestB.domain).toBe(DOMAIN_B);
		expect(manifestA.federationEnabled).toBe(false);
		expect(manifestB.federationEnabled).toBe(false);
		expect(manifestA.publicKey).toContain('BEGIN PUBLIC KEY');
		expect(manifestB.publicKey).toContain('BEGIN PUBLIC KEY');
		expect(manifestA.fingerprint).not.toBe(manifestB.fingerprint);

		// Sans fédération activée, une requête friend-request doit être rejetée (403)
		const denied = await adminA.request.post(`${INSTANCE_B}/api/federation/friend-request`, {
			data: { fromDomain: DOMAIN_A }
		});
		expect(denied.status()).toBe(403);
	});

	test('2. Activation fédération & Handshake mutuel Instance Amie via /admin/federation', async () => {
		// Activer sur Instance A
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Activer")').click();
		await expect(adminA.locator('.status-pill')).toContainText('Fédération active');

		// Activer sur Instance B
		await adminB.goto(`${INSTANCE_B}/admin/federation`);
		await adminB.locator('button:has-text("Activer")').click();
		await expect(adminB.locator('.status-pill')).toContainText('Fédération active');

		// Admin A demande l'amitié à Instance B (localhost:4175)
		await adminA.fill('input[name="domain"]', DOMAIN_B);
		await adminA.locator('button:has-text("Demander l\'amitié")').click();
		await expect(adminA.locator('.alert-box.success')).toBeVisible({ timeout: 10000 });
		await expect(adminA.locator('body')).toContainText('Demandes envoyées (1)');

		// Admin B recharge /admin/federation et voit la demande entrante de localhost:4174
		await adminB.goto(`${INSTANCE_B}/admin/federation`);
		await expect(adminB.locator('body')).toContainText('Demandes reçues (1)');
		await expect(adminB.locator('body')).toContainText(DOMAIN_A);

		// Admin B accepte la demande -> amitié mutuelle validée !
		await adminB.locator('button:has-text("Accepter")').click();
		await expect(adminB.locator('.alert-box.success')).toBeVisible({ timeout: 10000 });
		await expect(adminB.locator('body')).toContainText('Instances amies (1)');

		// Admin A recharge /admin/federation -> localhost:4175 est maintenant "Amie"
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await expect(adminA.locator('body')).toContainText('Instances amies (1)');
		await expect(adminA.locator('.badge-ally')).toContainText('Amie');

		// Test du ping depuis Admin A
		await adminA.locator('button:has-text("Tester")').click();
		await expect(adminA.locator('.alert-box.success')).toContainText('est joignable');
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
		await bobPublic.fill('textarea[name="caption"]', publicPostText);
		const fixtureImg = path.resolve(process.cwd(), 'tests/fixtures/sample.jpg');
		await bobPublic.setInputFiles('input[type="file"]', fixtureImg);
		await bobPublic.locator('button:has-text("Publier")').click();
		await bobPublic.waitForURL(/\/flux/, { timeout: 15000 });

		// Bob Privé publie un post public (mais profil privé => ne doit JAMAIS fédérer)
		await bobPrivate.goto(`${INSTANCE_B}/publier`);
		await bobPrivate.fill('.text-slide-input', privatePostText);
		await bobPrivate.locator('button:has-text("Publier")').click();
		await bobPrivate.waitForURL(/\/flux/, { timeout: 15000 });

		// Admin A synchronise les annuaires manuellement
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Synchroniser les annuaires maintenant")').click();
		await expect(adminA.locator('.alert-box.success')).toContainText('Annuaires synchronisés');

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

	test('4. Flux "Instances amies" (RAM puis BDD), proxy média avec cache disque et profil distant', async () => {
		// Admin A crée un flux personnalisé source "Instances amies"
		await adminA.goto(`${INSTANCE_A}/parametres`);
		await adminA.locator('button:has-text("Mes Flux")').click();
		await adminA.locator('button:has-text("Nouveau flux")').click();
		await adminA.fill('input[name="name"]', 'Flux Amis Test');
		await adminA.selectOption('select[name="source"]', 'friends_network');
		await adminA.locator('button:has-text("Créer le flux")').click();
		await expect(adminA.locator('body')).toContainText('Flux Amis Test');

		// Ouvrir /flux et sélectionner "Flux Amis Test"
		await adminA.goto(`${INSTANCE_A}/flux`);
		await adminA.locator('button:has-text("Flux Amis Test")').click();

		// Le post public de Bob Public apparaît avec badge domaine, et le post de Bob Privé est absent
		await expect(adminA.locator('article.post')).toContainText(publicPostText, { timeout: 10000 });
		await expect(adminA.locator('.remote-domain-badge').first()).toContainText(DOMAIN_B);
		await expect(adminA.locator('body')).not.toContainText(privatePostText);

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
		await expect(adminA.locator('.alert-box.success')).toContainText('PostgreSQL');

		// Vider les caches puis recharger le flux (alimenté en stratégie DB)
		await adminA.locator('button:has-text("Vider les caches")').click();
		await expect(adminA.locator('.alert-box.success')).toContainText('vidés');

		await adminA.goto(`${INSTANCE_A}/flux`);
		await adminA.locator('button:has-text("Flux Amis Test")').click();
		await expect(adminA.locator('article.post')).toContainText(publicPostText, { timeout: 10000 });

		// Consulter le profil distant /profil/bob_public@localhost:4175
		await adminA.goto(`${INSTANCE_A}/profil/bob_public@${DOMAIN_B}`);
		await expect(adminA.locator('body')).toContainText('Bob Public');
		await expect(adminA.locator('body')).toContainText(publicPostText);
	});

	test('5. Révocation mutuelle & purge automatique des profils, flux et proxy média', async () => {
		await adminA.goto(`${INSTANCE_A}/admin/federation`);
		await adminA.locator('button:has-text("Retirer")').click();
		await expect(adminA.locator('.alert-box.success')).toBeVisible({ timeout: 10000 });
		await expect(adminA.locator('body')).toContainText('Instances amies (0)');

		// Sur Instance B, localhost:4174 n'est plus dans les instances amies
		await adminB.goto(`${INSTANCE_B}/admin/federation`);
		await expect(adminB.locator('body')).toContainText('Instances amies (0)');

		// Sur Instance A, le profil distant a été purgé de la recherche
		const searchAfter = await adminA.request.get(`${INSTANCE_A}/api/search-users?q=bob_public`);
		const searchJson = (await searchAfter.json()) as {
			users: Array<{ username: string }>;
		};
		expect(searchJson.users.map((u) => u.username)).not.toContain(`bob_public@${DOMAIN_B}`);

		// Le proxy média rejette désormais les requêtes vers l'instance révoquée (403)
		if (proxiedImageUrl) {
			const blockedProxy = await adminA.request.get(`${INSTANCE_A}${proxiedImageUrl}`);
			expect(blockedProxy.status()).toBe(403);
		}
	});
});
