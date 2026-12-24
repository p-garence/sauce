import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { getKey, registerNewUser, type RegisteredUser } from './helpers';

interface MockIngestedPost {
	originDomain: string;
	postId: string;
	authorUsername: string;
	mediaType: string;
	tags: string[];
	likesCount: number;
	commentsCount: number;
	createdAt: string;
}

interface MockIngestedEvent {
	anonActorKey: string;
	action: 'add' | 'remove';
	kind: 'like' | 'comment' | 'hide' | 'follow';
	originDomain: string;
	postId?: string;
	authorUsername?: string;
}

interface MockRecommendCall {
	algoId: string;
	params?: Record<string, unknown>;
	anonActorKey?: string | null;
	ephemeralSeeds?: {
		likedPostKeys: string[];
		engagedAuthorKeys: string[];
		followedAuthorKeys: string[];
		hiddenPostKeys: string[];
	} | null;
	excludePostKeys?: string[];
}

test.describe
	.serial('Algorithmes de recommandation : Administration, Consentement, Store, Flux & Repli', () => {
	const RECO_TOKEN = 'e2e_reco_secret_bearer_token_123456';

	let mockServer: http.Server;
	let mockBaseUrl = '';
	let simulateOutage = false;

	const ingestedPosts = new Map<string, MockIngestedPost>();
	const ingestedEvents: MockIngestedEvent[] = [];
	const purgedActors: string[] = [];
	const deletedPostIds: string[] = [];
	const unlistedAuthors: string[] = [];
	const recommendCalls: MockRecommendCall[] = [];

	let adminContext: BrowserContext;
	let adminPage: Page;
	let creatorContext: BrowserContext;
	let creatorPage: Page;
	let readerContext: BrowserContext;
	let readerPage: Page;

	let creatorUser: RegisteredUser;
	let publicPostId = '';
	let privatePostId = '';
	const publicPostText = `Post Public Algo E2E ${Date.now()}`;
	const privatePostText = `Post Privé Algo E2E ${Date.now()}`;
	const customAlgoFeedName = `Pour Toi E2E ${Date.now()}`;

	test.beforeAll(async ({ browser }) => {
		// 1. Démarrage d'un serveur social_reco léger en mémoire sur un port éphémère local
		mockServer = http.createServer(async (req, res) => {
			const send = (code: number, payload: unknown) => {
				const raw = JSON.stringify(payload);
				res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
				res.end(raw);
			};

			if (simulateOutage) {
				return send(503, { error: 'Maintenance simulée social_reco' });
			}

			const url = new URL(req.url || '/', 'http://127.0.0.1');
			const authHeader = req.headers.authorization || '';
			const isAuthed = authHeader === `Bearer ${RECO_TOKEN}`;

			if (req.method === 'GET' && url.pathname === '/v1/health') {
				if (!isAuthed) return send(200, { ok: true });
				return send(200, {
					ok: true,
					version: '0.1.0',
					postsCount: ingestedPosts.size,
					algorithmsCount: 1
				});
			}

			if (!isAuthed) {
				return send(401, { error: 'Non autorisé' });
			}

			const chunks: Buffer[] = [];
			for await (const c of req) {
				chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
			}
			const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

			if (req.method === 'GET' && url.pathname === '/v1/algorithms') {
				return send(200, {
					algorithms: [
						{
							id: 'for-you-clusters-v1',
							name: 'Pour Toi · Clusters & Affinités',
							description: 'Algorithme collaboratif par clusters de co-engagement.',
							author: 'Sauce & Ail',
							version: '1.0.0',
							paramsSchema: [
								{
									key: 'spice',
									label: 'Piquant (Hors de ma bulle)',
									type: 'range',
									min: 0,
									max: 1,
									step: 0.05,
									default: 0.2
								},
								{
									key: 'objective',
									label: 'Objectif du flux',
									type: 'select',
									options: [
										{ value: 'balanced', label: 'Équilibré' },
										{ value: 'likes', label: 'Coups de coeur' }
									],
									default: 'balanced'
								}
							]
						}
					]
				});
			}

			if (req.method === 'POST' && url.pathname === '/v1/ingest/posts') {
				const list = Array.isArray(body.posts) ? (body.posts as MockIngestedPost[]) : [];
				for (const p of list) {
					ingestedPosts.set(`${p.originDomain}/${p.postId}`, p);
				}
				return send(200, { upserted: list.length });
			}

			if (req.method === 'POST' && url.pathname === '/v1/ingest/posts/delete') {
				let deleted = 0;
				if (Array.isArray(body.postIds)) {
					for (const id of body.postIds as string[]) {
						deletedPostIds.push(id);
						if (ingestedPosts.delete(`${body.originDomain}/${id}`)) deleted++;
					}
				}
				if (typeof body.authorUsername === 'string' && body.authorUsername) {
					unlistedAuthors.push(body.authorUsername);
					for (const [k, v] of ingestedPosts.entries()) {
						if (v.authorUsername.toLowerCase() === body.authorUsername.toLowerCase()) {
							ingestedPosts.delete(k);
							deleted++;
						}
					}
				}
				return send(200, { deleted });
			}

			if (req.method === 'POST' && url.pathname === '/v1/ingest/events') {
				const evs = Array.isArray(body.events) ? (body.events as MockIngestedEvent[]) : [];
				ingestedEvents.push(...evs);
				return send(200, { processed: evs.length });
			}

			if (req.method === 'POST' && url.pathname === '/v1/ingest/actors/purge') {
				if (typeof body.anonActorKey === 'string') {
					purgedActors.push(body.anonActorKey);
				}
				return send(200, { purgedEvents: 1, purgedFollows: 0 });
			}

			if (req.method === 'POST' && url.pathname === '/v1/graph/refresh') {
				return send(200, { similarityEdges: 2, authorBaselines: 1 });
			}

			if (req.method === 'POST' && url.pathname === '/v1/recommend') {
				recommendCalls.push(body as MockRecommendCall);
				// Renvoyer en priorité le post public du créateur test
				const creatorPost = Array.from(ingestedPosts.values()).find(
					(p) => p.postId === publicPostId
				);
				const items = creatorPost
					? [
							{
								originDomain: creatorPost.originDomain,
								postId: creatorPost.postId,
								score: 9.5
							}
						]
					: Array.from(ingestedPosts.values())
							.slice(0, 5)
							.map((p, idx) => ({
								originDomain: p.originDomain,
								postId: p.postId,
								score: 5 - idx * 0.5
							}));
				return send(200, {
					algoId: body.algoId || 'for-you-clusters-v1',
					items,
					nextSession: null
				});
			}

			return send(404, { error: 'Not found' });
		});

		await new Promise<void>((resolve) => {
			mockServer.listen(0, '127.0.0.1', () => resolve());
		});
		const addr = mockServer.address() as AddressInfo;
		mockBaseUrl = `http://127.0.0.1:${addr.port}`;

		// 2. Connexion Admin + Inscription Créateur & Lecteur
		adminContext = await browser.newContext();
		adminPage = await adminContext.newPage();
		await adminPage.goto('/login', { waitUntil: 'networkidle' });
		await adminPage.fill('input#identifier', 'admin@admin.com');
		await adminPage.fill('input#secretKey', 'password123');
		await adminPage.click('button[type="submit"]:has-text("Se connecter")');
		await adminPage.waitForURL(/.*\/flux/);

		creatorContext = await browser.newContext();
		creatorPage = await creatorContext.newPage();
		creatorUser = await registerNewUser(creatorPage, getKey(18), {
			name: 'Créateur Algo E2E'
		});

		readerContext = await browser.newContext();
		readerPage = await readerContext.newPage();
		await registerNewUser(readerPage, getKey(19), {
			name: 'Lectrice Algo E2E'
		});
	});

	test.afterAll(async () => {
		// Nettoyage systématique du serveur configuré pour laisser la base propre
		try {
			await adminPage.goto('/admin/algorithms');
			adminPage.on('dialog', (d) => d.accept());
			const delBtns = adminPage.locator('button:has-text("Supprimer")');
			const count = await delBtns.count();
			for (let i = 0; i < count; i++) {
				await delBtns.first().click();
			}
		} catch {
			// Ignoré si déjà supprimé par le dernier test
		}

		await adminContext?.close();
		await creatorContext?.close();
		await readerContext?.close();
		await new Promise<void>((resolve) => mockServer?.close(() => resolve()));
	});

	test("1. Contrôle d'accès /admin/algorithms et onglet Algorithmes masqué par défaut", async () => {
		await readerPage.goto('/admin/algorithms');
		await expect(readerPage).toHaveURL(/.*\/flux/);

		await readerPage.goto('/parametres');
		await expect(
			readerPage.locator('.tabs-nav button.tab-btn:has-text("Algorithmes")')
		).toHaveCount(0);
	});

	test("2. Publication d'un post public et d'un post privé, connexion du moteur social_reco et indexation sélective", async () => {
		// Post public
		await creatorPage.goto('/publier');
		await creatorPage.fill('.text-slide-input', publicPostText);
		await creatorPage.locator('button:has-text("Publier")').click();
		await creatorPage.waitForURL(/.*\/flux/);
		const pubEl = creatorPage.locator(`article.post:has-text("${publicPostText}")`).first();
		await expect(pubEl).toBeVisible();
		publicPostId = ((await pubEl.getAttribute('id')) || '').replace('post-', '');
		expect(publicPostId).not.toBe('');

		// Post privé (ne doit JAMAIS partir vers social_reco)
		await creatorPage.goto('/publier');
		await creatorPage.fill('.text-slide-input', privatePostText);
		const selectVis = creatorPage.locator('.setting-row select, select[name="visibility"]').first();
		await selectVis.selectOption('private');
		await creatorPage.locator('button:has-text("Publier")').click();
		await creatorPage.waitForURL(/.*\/flux/);
		const privEl = creatorPage.locator(`article.post:has-text("${privatePostText}")`).first();
		await expect(privEl).toBeVisible();
		privatePostId = ((await privEl.getAttribute('id')) || '').replace('post-', '');
		expect(privatePostId).not.toBe('');

		// Connexion du serveur social_reco par l'admin
		await adminPage.goto('/admin/algorithms');
		await expect(adminPage.locator('h1.page-title')).toContainText('Algorithmes de recommandation');

		await adminPage.fill('input#reco-server-name', 'Moteur E2E Local');
		await adminPage.fill('input#reco-server-url', mockBaseUrl);
		await adminPage.fill('input#reco-server-token', RECO_TOKEN);
		await adminPage.click('button[type="submit"]:has-text("Tester et ajouter le serveur")');

		await expect(adminPage.locator('h2:has-text("Moteur E2E Local")')).toBeVisible();
		await expect(adminPage.locator('.algo-name:has-text("Pour Toi")')).toBeVisible();

		// Backfill initial des posts publics locaux
		await adminPage.click('button:has-text("Indexer les posts publics")');
		await expect(adminPage.locator('.alert-success')).toContainText('Indexation initiale terminée');

		// Vérification stricte d'isolation : le post public est indexé, le post privé est absent
		const indexedIds = Array.from(ingestedPosts.values()).map((p) => p.postId);
		expect(indexedIds).toContain(publicPostId);
		expect(indexedIds).not.toContain(privatePostId);
	});

	test('3. Onglet Algorithmes visible, consentement HMAC total, installation Store, lecture /flux et purge RGPD au passage en partial', async () => {
		await readerPage.goto('/parametres');
		const algoTabBtn = readerPage.locator('.tabs-nav button.tab-btn:has-text("Algorithmes")');
		await expect(algoTabBtn).toBeVisible();
		await algoTabBtn.click();

		// Bandeau d'avertissement affiché tant que consentLevel === 'none'
		await expect(
			readerPage.locator('text=Votre consentement est actuellement réglé sur')
		).toBeVisible();

		// Passage en mode `total` (Contribution collaborative anonymisée)
		await readerPage
			.locator('label.consent-card:has-text("Contribution collaborative anonymisée")')
			.click();
		await readerPage.click('button[type="submit"]:has-text("Enregistrer mon choix")');
		await expect(readerPage.locator('.alert-success')).toContainText(
			'Contribution collaborative anonymisée activée'
		);

		// La lectrice like le post public -> événement HMAC transmis à social_reco
		const likeRes = await readerPage.request.post('/api/like', {
			data: { postId: publicPostId, action: 'like' }
		});
		expect(likeRes.status()).toBe(200);

		await expect
			.poll(() => ingestedEvents.find((e) => e.postId === publicPostId && e.kind === 'like'))
			.toBeTruthy();

		const capturedEvent = ingestedEvents.find(
			(e) => e.postId === publicPostId && e.kind === 'like'
		)!;
		expect(capturedEvent.anonActorKey).toMatch(/^[0-9a-f]{64}$/);

		// Installation de l'algorithme depuis le Store avec nom personnalisé
		await readerPage.goto('/parametres?tab=algorithms');
		const storeCard = readerPage.locator('.store-card').first();
		await storeCard.locator('select.param-select').selectOption('likes');
		await storeCard.locator('input[name="name"]').fill(customAlgoFeedName);
		await storeCard.locator('button[type="submit"]:has-text("Ajouter à mes flux")').click();
		await expect(readerPage.locator('.alert-success')).toContainText(customAlgoFeedName);

		// Consultation sur /flux : le flux recommandé est actif et interroge /v1/recommend avec anonActorKey
		recommendCalls.length = 0;
		await readerPage.goto('/flux');
		await expect(readerPage.locator('button.feed-selector')).toContainText(customAlgoFeedName);
		await expect(readerPage.locator(`article.post:has-text("${publicPostText}")`)).toBeVisible();

		expect(recommendCalls.length).toBeGreaterThan(0);
		const totalCall = recommendCalls[recommendCalls.length - 1];
		expect(totalCall.anonActorKey).toBe(capturedEvent.anonActorKey);
		expect(totalCall.params?.objective).toBe('likes');

		// Bascule de `total` vers `partial` -> purge immédiate de l'acteur HMAC sur social_reco
		await readerPage.goto('/parametres?tab=algorithms');
		await readerPage.locator('label.consent-card:has-text("Affinité locale & éphémère")').click();
		await readerPage.click('button[type="submit"]:has-text("Enregistrer mon choix")');
		await expect(readerPage.locator('.alert-success')).toContainText(
			'Affinité locale & éphémère activée'
		);

		expect(purgedActors).toContain(capturedEvent.anonActorKey);

		// En mode `partial`, /v1/recommend reçoit `anonActorKey: null` et `ephemeralSeeds` en mémoire
		recommendCalls.length = 0;
		await readerPage.goto('/flux');
		await expect(readerPage.locator(`article.post:has-text("${publicPostText}")`)).toBeVisible();
		const partialCall = recommendCalls[recommendCalls.length - 1];
		expect(partialCall.anonActorKey).toBeNull();
		expect(
			partialCall.ephemeralSeeds?.likedPostKeys.some((k) => k.endsWith(`/${publicPostId}`))
		).toBe(true);
	});

	test('4. Repli local sans erreur en cas de panne social_reco, désindexation sur passage en privé et nettoyage admin', async () => {
		// Simulation de panne du serveur social_reco -> repli gracieux sur /flux (pas d'erreur 500)
		simulateOutage = true;
		await readerPage.goto('/flux');
		await expect(readerPage.locator('button.feed-selector')).toContainText(customAlgoFeedName);
		await expect(readerPage.locator(`article.post:has-text("${publicPostText}")`)).toBeVisible();
		simulateOutage = false;

		// Le créateur passe son profil en privé -> désindexation automatique de son pseudo sur social_reco
		await creatorPage.goto('/parametres?tab=privacy');
		await expect(creatorPage.locator('h2:has-text("Confidentialité du profil")')).toBeVisible();
		await creatorPage.locator('label:has-text("Profil public")').click();
		await expect
			.poll(() =>
				unlistedAuthors.some((u) => u.toLowerCase() === creatorUser.username.toLowerCase())
			)
			.toBe(true);

		// Et la suppression directe du post propage aussi PostDelete vers social_reco
		const delRes = await creatorPage.request.delete(`/api/posts/${publicPostId}`, {
			headers: { Origin: 'http://localhost:4173' }
		});
		expect(delRes.status()).toBe(200);
		await expect.poll(() => deletedPostIds.includes(publicPostId)).toBe(true);

		// Suppression du serveur par l'admin -> l'onglet Algorithmes disparaît chez les membres
		await adminPage.goto('/admin/algorithms');
		adminPage.once('dialog', (d) => d.accept());
		await adminPage.locator('button:has-text("Supprimer")').first().click();
		await expect(adminPage.locator('.alert-success')).toContainText('supprimé');

		await readerPage.goto('/parametres');
		await expect(
			readerPage.locator('.tabs-nav button.tab-btn:has-text("Algorithmes")')
		).toHaveCount(0);
	});
});
