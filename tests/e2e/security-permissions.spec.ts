import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { getKey, registerNewUser, type RegisteredUser } from './helpers';

test.describe.serial("Sécurité, Contrôle d'accès et Permissions négatives", () => {
	let contextA: BrowserContext;
	let contextB: BrowserContext;
	let pageA: Page;
	let pageB: Page;

	let userA: RegisteredUser;
	let userB: RegisteredUser;

	let userAPostId: string | null = null;
	let userAPrivatePostId: string | null = null;

	test.beforeAll(async ({ browser }) => {
		const keyA = getKey(11);
		const keyB = getKey(12);

		contextA = await browser.newContext();
		pageA = await contextA.newPage();
		userA = await registerNewUser(pageA, keyA, { name: 'Victor Propriétaire' });

		contextB = await browser.newContext();
		pageB = await contextB.newPage();
		userB = await registerNewUser(pageB, keyB, { name: 'Inès Tiers' });
	});

	test.afterAll(async () => {
		await contextA.close();
		await contextB.close();
	});

	test('1. Visiteur non connecté : Redirection obligatoire des routes protégées', async ({
		browser
	}) => {
		const guestContext = await browser.newContext();
		const guestPage = await guestContext.newPage();

		const protectedRoutes = ['/flux', '/publier', '/parametres', '/chat', '/modifier_profil'];

		for (const route of protectedRoutes) {
			await guestPage.goto(route);
			// Doit être redirigé vers l'accueil ou le login
			await expect(guestPage).not.toHaveURL(new RegExp(`.*${route}`));
		}

		await guestContext.close();
	});

	test('2. Visiteur non connecté : Rejet des endpoints API sensibles (401)', async ({
		request
	}) => {
		// Tentative d'upload sans session
		const resUpload = await request.post('/api/upload', {
			headers: { Origin: 'http://localhost:4173' }
		});
		expect(resUpload.status()).toBe(401);

		// Tentative de suppression d'un post sans session
		const resDelete = await request.delete('/api/posts/00000000-0000-0000-0000-000000000000', {
			headers: { Origin: 'http://localhost:4173' }
		});
		expect(resDelete.status()).toBe(401);

		// Tentative de gestion de follow sans session
		const resFollow = await request.post('/api/follow/manage', {
			data: { followerId: 'fake-id', action: 'accept' }
		});
		expect(resFollow.status()).toBe(401);
	});

	test('3. Création des posts par Victor (1 public, 1 privé)', async () => {
		// Post 1 : Public
		await pageA.goto('/publier');
		await pageA.fill('.text-slide-input', 'Post Public de Victor');
		await pageA.locator('button:has-text("Publier")').click();
		await pageA.goto('/flux');
		const publicPost = pageA.locator('article.post:has-text("Post Public de Victor")').first();
		const domIdA = await publicPost.getAttribute('id');
		userAPostId = domIdA?.replace('post-', '') || null;

		// Post 2 : Privé
		await pageA.goto('/publier');
		await pageA.fill('.text-slide-input', 'Post Ultra Secret de Victor');
		// Choix visibilité privée via le sélecteur
		const selectVis = pageA.locator('.setting-row select, select[name="visibility"]').first();
		if (await selectVis.isVisible()) {
			await selectVis.selectOption('private');
		}
		await pageA.locator('button:has-text("Publier")').click();
		await pageA.goto('/flux');
		const privatePost = pageA
			.locator('article.post:has-text("Post Ultra Secret de Victor")')
			.first();
		const domIdB = await privatePost.getAttribute('id');
		userAPrivatePostId = domIdB?.replace('post-', '') || null;
	});

	test('4. Inès ne peut pas supprimer le post de Victor (IDOR)', async () => {
		test.skip(!userAPostId, 'Post public non créé');

		// Inès appelle directement l'API de suppression avec sa session légitime mais sur le post de Victor
		const response = await pageB.request.delete(`/api/posts/${userAPostId}`, {
			headers: { Origin: 'http://localhost:4173' }
		});

		// Le serveur doit rejeter l'opération (404 Not Found / non autorisé pour empêcher l'IDOR)
		expect([403, 404]).toContain(response.status());

		// On vérifie que le post de Victor est toujours bien vivant
		await pageA.goto(`/post/${userAPostId}`);
		await expect(pageA.locator('article.post')).toBeVisible();
	});

	test('5. Inès ne peut pas accéder au post privé de Victor', async () => {
		test.skip(!userAPrivatePostId, 'Post privé non créé');

		// Inès tente d'accéder au post privé
		await pageB.goto(`/post/${userAPrivatePostId}`);

		// Doit afficher que le post est introuvable ou restreint
		await expect(pageB.locator('body')).toContainText(/introuvable|n'existe pas|supprimée/i);
	});

	test("6. Inès ne peut pas manipuler les groupes d'audience de Victor (IDOR)", async () => {
		// Inès tente d'ajouter un membre dans un groupe arbitraire non autorisé
		const response = await pageB.request.post('/api/groups/members', {
			data: {
				groupId: '00000000-0000-0000-0000-000000000000',
				targetId: '00000000-0000-0000-0000-000000000001'
			}
		});
		// Rejet strict avec 403 Forbidden
		expect(response.status()).toBe(403);
	});

	test('7. Inès ne peut pas aimer (liker) un post privé de Victor', async () => {
		test.skip(!userAPrivatePostId, 'Post privé non créé');

		// Inès tente de liker le post privé de Victor via l'API
		const response = await pageB.request.post('/api/like', {
			data: { postId: userAPrivatePostId, action: 'like' }
		});
		// Le serveur vérifie assertCanSeePost et rejette
		expect([403, 404]).toContain(response.status());
	});

	test("8. Prévention du Path Traversal sur l'accès aux fichiers médias", async ({ request }) => {
		// Tentative de traversal
		const resTraversal = await request.get('/media/..%2f..%2fetc%2fpasswd');
		expect([400, 404]).toContain(resTraversal.status());

		// Fichier inexistant
		const resNotFound = await request.get('/media/non-existent-secret-file.webp');
		expect(resNotFound.status()).toBe(404);
	});

	test('9. Passage en profil privé : verrouillage automatique de "Approuver les abonnés" et avertissement non-destructif', async () => {
		test.skip(!userAPostId, 'Post public non créé');

		await pageA.goto('/parametres');
		await pageA.locator('.tabs-nav button.tab-btn:has-text("Vie Privée")').click();

		const publicToggleLabel = pageA.locator('label.setting-row:has-text("Profil public")').first();
		const publicToggle = publicToggleLabel.locator('input[type="checkbox"]');
		const followApprovalToggle = pageA
			.locator('label.setting-row:has-text("Approuver les abonnés") input[type="checkbox"]')
			.first();

		// Par défaut le profil est public
		await expect(publicToggle).toBeChecked();

		// Victor passe son profil en privé et attend la sauvegarde serveur
		const savePromise = pageA.waitForResponse(
			(res) => res.url().includes('updatePrivacyToggles') && res.request().method() === 'POST',
			{ timeout: 10000 }
		);
		await publicToggleLabel.click();
		await savePromise;

		// "Approuver les abonnés" doit automatiquement être coché et grisé (disabled)
		await expect(followApprovalToggle).toBeChecked();
		await expect(followApprovalToggle).toBeDisabled();
		await expect(pageA.locator('body')).toContainText(
			'Activé automatiquement en mode profil privé.'
		);

		// Le post public de Victor existe toujours (non-destructif) avec le badge cadenas d'avertissement
		await pageA.goto(`/post/${userAPostId}`);
		await expect(pageA.locator('article.post')).toContainText('Post Public de Victor');
		await expect(pageA.locator('.private-warning-badge')).toBeVisible();
	});

	test('10. Profil privé : blocage anonyme, écran privé pour non-abonné et placeholder "Commentaire privé"', async ({
		browser
	}) => {
		test.skip(!userAPostId, 'Post public non créé');

		// A. Visiteur non connecté sur /profil/victor -> écran "Ce profil est privé" sans fuite
		const guestContext = await browser.newContext();
		const guestPage = await guestContext.newPage();

		await guestPage.goto(`/profil/${userA.username}`);
		await expect(guestPage.locator('.private-profile-gate')).toContainText('Ce profil est privé');
		await expect(guestPage.locator('body')).not.toContainText('Post Public de Victor');

		// Visiteur anonyme sur le post public de Victor -> introuvable
		await guestPage.goto(`/post/${userAPostId}`);
		await expect(guestPage.locator('body')).toContainText(/introuvable|n'existe pas|privé/i);
		await guestContext.close();

		// B. Inès (connectée, non abonnée) sur /profil/victor -> écran profil privé + bouton Suivre
		await pageB.goto(`/profil/${userA.username}`);
		await expect(pageB.locator('.private-profile-gate')).toContainText('Ce profil est privé');
		await expect(pageB.locator('body')).not.toContainText('Post Public de Victor');

		// Inès ne peut pas accéder à la liste des abonnés de Victor (403)
		const followersRes = await pageB.request.get(`/profil/${userA.username}/abonnes`);
		expect(followersRes.status()).toBe(403);

		// C. Inès publie un post public, Victor (profil privé) le commente -> Inès voit "Profil privé / Commentaire privé"
		await pageB.goto('/publier');
		const inesPostText = `Post Public Inès ${Date.now()}`;
		await pageB.fill('.text-slide-input', inesPostText);
		await pageB.locator('button:has-text("Publier")').click();
		await pageB.waitForURL(/\/flux/, { timeout: 15000 });

		const inesPostEl = pageB.locator(`article.post:has-text("${inesPostText}")`).first();
		await expect(inesPostEl).toBeVisible();
		const inesPostDomId = await inesPostEl.getAttribute('id');
		const inesPostId = inesPostDomId?.replace('post-', '') || null;
		expect(inesPostId).toBeTruthy();

		// Victor commente le post public d'Inès
		const commentSecretText = `Commentaire discret de Victor ${Date.now()}`;
		const commentRes = await pageA.request.post('/api/comments', {
			data: { postId: inesPostId, content: commentSecretText }
		});
		expect(commentRes.status()).toBe(200);

		// Inès (non abonnée à Victor) récupère les commentaires : placeholder "Profil privé" / "Commentaire privé"
		const commentsListRes = await pageB.request.get(`/api/comments?postId=${inesPostId}`);
		expect(commentsListRes.status()).toBe(200);
		const commentsList = (await commentsListRes.json()) as Array<{
			content: string;
			isPrivate?: boolean;
			author?: { name?: string };
		}>;
		const privateComment = commentsList.find((c) => c.isPrivate);
		expect(privateComment).toBeTruthy();
		expect(privateComment?.content).toBe('Commentaire privé');
		expect(privateComment?.author?.name).toBe('Profil privé');
		expect(JSON.stringify(commentsList)).not.toContain(commentSecretText);
	});

	test("11. Profil privé : demande d'abonnement obligatoire puis accès complet après acceptation", async () => {
		test.skip(!userAPostId, 'Post public non créé');

		// Inès demande à s'abonner à Victor
		await pageB.goto(`/profil/${userA.username}`);
		const followBtn = pageB
			.locator('button:has-text("S\'abonner"), button:has-text("Suivre")')
			.first();
		await expect(followBtn).toBeVisible();
		await followBtn.click();

		// La demande doit rester en attente (approbation forcée en mode profil privé)
		await expect(pageB.locator('button:has-text("Demande envoyée")').first()).toBeVisible({
			timeout: 5000
		});

		// Victor accepte la demande d'Inès depuis ses invitations
		await pageA.goto(`/profil/${userA.username}/invites`);
		const requestRow = pageA.locator(`.request-row:has-text("${userB.username}")`);
		await expect(requestRow).toBeVisible({ timeout: 10000 });
		await Promise.all([
			pageA.waitForResponse(
				(res) => res.url().includes('/api/follow/manage') && res.request().method() === 'POST'
			),
			requestRow.locator('button.btn.accept:has-text("Confirmer")').click()
		]);
		await expect(pageA.locator('.empty-state')).toBeVisible({ timeout: 10000 });

		// Inès recharge le profil de Victor et accède désormais à ses posts publics
		await pageB.goto(`/profil/${userA.username}`);
		await expect(pageB.locator('.private-profile-gate')).toBeHidden();
		await expect(pageB.locator('body')).toContainText('Post Public de Victor');
	});

	test('12. Mode visiteur public : /login -> "Voir la partie publique" -> /public -> profil public', async ({
		browser
	}) => {
		const guestContext = await browser.newContext();
		const guestPage = await guestContext.newPage();

		// 1. Arrivée sur /login : le bouton "Voir la partie publique" est visible
		await guestPage.goto('/login');
		const publicLink = guestPage.getByRole('link', { name: 'Voir la partie publique' });
		await expect(publicLink).toBeVisible();

		// 2. Navigation vers /public
		await publicLink.click();
		await guestPage.waitForURL(/\/public/, { timeout: 10000 });
		await expect(guestPage.locator('.public-pill')).toContainText('Partie publique');

		// 3. Le post public d'Inès (profil public) est visible, mais pas les posts de Victor (profil privé)
		await expect(guestPage.locator('body')).toContainText('Post Public Inès');
		await expect(guestPage.locator('body')).not.toContainText('Post Public de Victor');
		await expect(guestPage.locator('body')).not.toContainText('Post Ultra Secret de Victor');

		// 4. Clic sur le profil public d'Inès -> accessible sans connexion
		await guestPage.goto(`/profil/${userB.username}`);
		await expect(guestPage.locator('.private-profile-gate')).toBeHidden();
		await expect(guestPage.locator('body')).toContainText('Inès Tiers');

		await guestContext.close();
	});
});
