import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { getKey, registerNewUser } from './helpers';

test.describe
	.serial('Brouillons de publications (Store, IndexedDB F5, Serveur & Confirmation)', () => {
	let contextA: BrowserContext;
	let pageA: Page;
	let contextB: BrowserContext;
	let pageB: Page;
	let savedDraftId: string | null = null;
	const draftText = `Brouillon E2E unique ${Date.now()}`;

	test.beforeAll(async ({ browser }) => {
		contextA = await browser.newContext();
		pageA = await contextA.newPage();
		await registerNewUser(pageA, getKey(16), { name: 'Auteur Brouillons' });

		contextB = await browser.newContext();
		pageB = await contextB.newPage();
		await registerNewUser(pageB, getKey(17), { name: 'Autre Utilisateur Brouillons' });
	});

	test.afterAll(async () => {
		await contextA?.close();
		await contextB?.close();
	});

	test('1. Le post en cours survit à la navigation (/flux -> /publier) et au rafraîchissement (F5 / IndexedDB)', async () => {
		await pageA.goto('/publier');

		const textInput = pageA.locator('.text-slide-input');
		await textInput.click();
		await textInput.fill('Premier panneau persistant');

		// Ajouter un second panneau texte
		await pageA.click('button:has-text("Ajouter panneau texte")');
		await expect(pageA.locator('.text-slide-input')).toBeVisible();
		await pageA.locator('.text-slide-input').click();
		await pageA.locator('.text-slide-input').fill('Deuxième panneau persistant');

		// Attendre la persistance IndexedDB (debounce 300ms)
		await pageA.waitForTimeout(500);

		// Navigation vers /flux puis retour sur /publier
		await pageA.goto('/flux');
		await expect(pageA).toHaveURL(/.*\/flux/);

		await pageA.goto('/publier');
		await expect(pageA.locator('.text-slide-input')).toContainText('Deuxième panneau persistant');

		// Rechargement complet (F5) -> restauration depuis IndexedDB
		await pageA.reload({ waitUntil: 'networkidle' });
		await expect(pageA.locator('.text-slide-input')).toContainText('Deuxième panneau persistant');
	});

	test('2. Clic sur la croix (×) affiche une confirmation avant suppression', async () => {
		const removeBtn = pageA.locator('button[aria-label="Supprimer ce panneau"]');
		await expect(removeBtn).toBeVisible();
		await removeBtn.click();

		const dialog = pageA.locator('[role="dialog"][aria-label="Confirmer la suppression"]');
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText('Supprimer ce panneau ?');

		// Annulation -> contenu conservé
		await dialog.locator('button:has-text("Annuler")').click();
		await expect(dialog).toBeHidden();
		await expect(pageA.locator('.text-slide-input')).toContainText('Deuxième panneau persistant');

		// Confirmation -> panneau supprimé, retour sur le premier panneau
		await removeBtn.click();
		await expect(dialog).toBeVisible();
		await dialog.locator('button:has-text("Supprimer")').click();
		await expect(dialog).toBeHidden();
		await expect(pageA.locator('.text-slide-input')).toContainText('Premier panneau persistant');
	});

	test('3. Sauvegarde en brouillon serveur, nettoyage de l’éditeur et isolation anti-IDOR', async () => {
		const textInput = pageA.locator('.text-slide-input');
		await textInput.click();
		await textInput.fill(draftText);

		await pageA.click('button:has-text("Sauvegarder le brouillon")');
		await expect(pageA.locator('.alert-box.success')).toContainText('Brouillon sauvegardé');

		// L'éditeur doit être vidé et le compteur doit passer à 1
		await expect(pageA.locator('.draft-count')).toHaveText('1');
		await expect(pageA.locator('.text-slide-input')).toHaveText('');

		// Récupérer l'ID du brouillon via API pour tester l'isolation côté utilisateur B
		const listRes = await pageA.request.get('/api/drafts');
		expect(listRes.status()).toBe(200);
		const listJson = (await listRes.json()) as { drafts: Array<{ id: string }> };
		expect(listJson.drafts.length).toBe(1);
		savedDraftId = listJson.drafts[0].id;

		const getByOther = await pageB.request.get(`/api/drafts/${savedDraftId}`);
		expect(getByOther.status()).toBe(404);

		const deleteByOther = await pageB.request.delete(`/api/drafts/${savedDraftId}`, {
			headers: { Origin: 'http://localhost:4173' }
		});
		expect(deleteByOther.status()).toBe(404);
	});

	test('4. Réouverture du brouillon, publication sur le flux et suppression automatique du brouillon', async () => {
		await pageA.click('button:has-text("Ouvrir un brouillon")');
		const modal = pageA.getByRole('dialog', { name: 'Mes brouillons' });
		await expect(modal).toBeVisible();
		await expect(modal).toContainText(draftText);

		await modal.locator('button:has-text("Ouvrir")').click();
		await expect(modal).toBeHidden();
		await expect(pageA.locator('.active-draft-badge')).toContainText('Brouillon ouvert');
		await expect(pageA.locator('.text-slide-input')).toContainText(draftText);

		// Publication du brouillon
		await pageA.click('button[type="submit"]:has-text("Publier")');
		await pageA.waitForURL(/.*\/flux/);
		await expect(pageA.locator('body')).toContainText(draftText);

		// Le brouillon doit avoir été automatiquement supprimé après publication
		const listAfterRes = await pageA.request.get('/api/drafts');
		expect(listAfterRes.status()).toBe(200);
		const listAfterJson = (await listAfterRes.json()) as { drafts: Array<{ id: string }> };
		expect(listAfterJson.drafts).toHaveLength(0);
	});
});
