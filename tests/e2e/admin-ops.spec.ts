import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { getKey, registerNewUser } from './helpers';

test.describe
	.serial('Administration : Mises à jour (Registry) et Sauvegardes (Export/Inspect)', () => {
	let adminContext: BrowserContext;
	let adminPage: Page;
	let userContext: BrowserContext;
	let userPage: Page;

	test.beforeAll(async ({ browser }) => {
		// 1. Connexion du compte administrateur créé par admin.setup.ts
		adminContext = await browser.newContext();
		adminPage = await adminContext.newPage();
		await adminPage.goto('/login', { waitUntil: 'networkidle' });
		await adminPage.fill('input#identifier', 'admin@admin.com');
		await adminPage.fill('input#secretKey', 'password123');
		await adminPage.click('button[type="submit"]:has-text("Se connecter")');
		await adminPage.waitForURL(/.*\/flux/);

		// 2. Création d'un utilisateur standard pour les tests d'autorisation
		userContext = await browser.newContext();
		userPage = await userContext.newPage();
		await registerNewUser(userPage, getKey(15), {
			name: 'Utilisateur Standard Ops'
		});
	});

	test.afterAll(async () => {
		await adminContext?.close();
		await userContext?.close();
	});

	test('1. Un utilisateur non-admin est bloqué sur /admin/backups, /admin/updates et les APIs associées', async () => {
		await userPage.goto('/admin/backups');
		await expect(userPage).toHaveURL(/.*\/flux/);

		await userPage.goto('/admin/updates');
		await expect(userPage).toHaveURL(/.*\/flux/);

		const exportRes = await userPage.request.get('/api/admin/backups/export');
		expect(exportRes.status()).toBe(403);

		const statusRes = await userPage.request.get('/api/admin/backups/status');
		expect(statusRes.status()).toBe(403);

		const importRes = await userPage.request.post('/api/admin/backups/import', {
			multipart: { action: 'inspect' }
		});
		expect(importRes.status()).toBe(403);
	});

	test('2. Page /admin/updates et endpoint /api/version fonctionnent pour un admin', async () => {
		const versionRes = await adminPage.request.get('/api/version');
		expect(versionRes.status()).toBe(200);
		const versionJson = (await versionRes.json()) as { version?: string };
		expect(versionJson.version).toMatch(/^\d+\.\d+\.\d+$/);

		await adminPage.goto('/admin/updates');
		await expect(adminPage).toHaveURL(/.*\/admin\/updates/);
		await expect(adminPage.locator('body')).toContainText(`v${versionJson.version}`);
	});

	test('3. Export complet de sauvegarde (.tar.gz) puis inspection avant restauration (cycle non destructif)', async () => {
		test.setTimeout(60000);
		await adminPage.goto('/admin/backups');
		await expect(adminPage).toHaveURL(/.*\/admin\/backups/);

		// A. Export direct de l'archive complète
		const exportRes = await adminPage.request.get('/api/admin/backups/export');
		expect(exportRes.status()).toBe(200);

		const disposition = exportRes.headers()['content-disposition'] || '';
		expect(disposition).toContain('.tar.gz');

		const archiveBuffer = await exportRes.body();
		expect(archiveBuffer.length).toBeGreaterThan(100);
		// Magic bytes GZIP (0x1f 0x8b)
		expect(archiveBuffer[0]).toBe(0x1f);
		expect(archiveBuffer[1]).toBe(0x8b);

		// B. Ré-upload sur /api/admin/backups/import avec action=inspect
		const inspectRes = await adminPage.request.post('/api/admin/backups/import', {
			headers: { Origin: 'http://localhost:4173' },
			multipart: {
				action: 'inspect',
				files: {
					name: 'e2e_backup_test.tar.gz',
					mimeType: 'application/gzip',
					buffer: archiveBuffer
				}
			}
		});

		expect(inspectRes.status()).toBe(200);
		const inspectJson = (await inspectRes.json()) as {
			success: boolean;
			inspectToken?: string;
			isEncrypted?: boolean;
			manifest?: { appVersion?: string; createdAt?: string };
		};
		expect(inspectJson.success).toBe(true);
		expect(inspectJson.inspectToken).toMatch(/^restore_/);
		expect(inspectJson.isEncrypted).toBe(false);
		expect(inspectJson.manifest).toBeTruthy();

		// C. Vérifier que le jeton de restauration invalide est bien rejeté
		const badRestoreRes = await adminPage.request.post('/api/admin/backups/import', {
			headers: { Origin: 'http://localhost:4173' },
			multipart: {
				action: 'restore',
				inspectToken: 'invalid_token'
			}
		});
		expect(badRestoreRes.status()).toBe(400);
	});

	test('4. Quota disque d’instance (/admin/storage) : mode illimité, plafond manuel en Go, persistance et réinitialisation', async () => {
		// Un utilisateur standard est bloqué sur /admin/storage
		await userPage.goto('/admin/storage');
		await expect(userPage).toHaveURL(/.*\/flux/);

		// L'admin ouvre /admin/storage (en self-hosted par défaut : illimité)
		await adminPage.goto('/admin/storage');
		await expect(adminPage).toHaveURL(/.*\/admin\/storage/);
		await expect(adminPage.locator('.badge-source')).toContainText('Illimité');

		// Définit un plafond manuel de 25 Go
		const quotaInput = adminPage.locator('input[name="quotaGb"]');
		await quotaInput.fill('25');
		await adminPage.click('button[type="submit"][value="custom"]');
		await expect(adminPage.locator('.badge-source')).toContainText('Plafond manuel actif');
		await expect(adminPage.locator('.server-storage-card')).toContainText('25 Go');

		// Vérifie la persistance après un rechargement de page
		await adminPage.reload();
		await expect(adminPage.locator('.badge-source')).toContainText('Plafond manuel actif');
		await expect(adminPage.locator('.server-storage-card')).toContainText('25 Go');

		// Vérifie que la sauvegarde des paramètres multimédias dans /admin/settings n'écrase pas le plafond d'instance
		await adminPage.goto('/admin/settings');
		await adminPage.click('button[role="tab"]:has-text("Médias et stockage")');
		await adminPage.click('form[action*="saveMedia"] button[type="submit"]');
		await adminPage.waitForLoadState('networkidle');
		await adminPage.goto('/admin/storage');
		await expect(adminPage.locator('.badge-source')).toContainText('Plafond manuel actif');

		// Repasse en mode illimité pour laisser l'instance de test propre
		await adminPage.click('button[type="submit"][value="unlimited"]');
		await expect(adminPage.locator('.badge-source')).toContainText('Illimité');
	});

	test('5. Hiérarchie des rôles : un co-admin accède à la gestion courante mais est bloqué sur les fonctions critiques (owner)', async () => {
		// Récupère l'ID de l'utilisateur standard via l'API admin (en tant qu'owner)
		const usersRes = await adminPage.request.get('/api/admin/users');
		expect(usersRes.status()).toBe(200);
		const usersList = (await usersRes.json()) as Array<{
			id: string;
			name: string | null;
			role: string;
		}>;
		const stdUser = usersList.find((u) => u.name === 'Utilisateur Standard Ops');
		const ownerUser = usersList.find((u) => u.role === 'owner');
		expect(stdUser).toBeTruthy();
		expect(ownerUser).toBeTruthy();

		// L'owner nomme cet utilisateur co-admin
		const promoteRes = await adminPage.request.patch(`/api/admin/users/${stdUser!.id}`, {
			data: { role: 'admin' }
		});
		expect(promoteRes.status()).toBe(200);

		try {
			// Le co-admin peut accéder au dashboard, à /admin/federation et à /admin/settings (Général + Défauts uniquement)
			await userPage.goto('/admin');
			await expect(userPage).toHaveURL(/.*\/admin$/);
			await expect(userPage.locator('a[href="/admin/backups"]')).toHaveCount(0);
			await expect(userPage.locator('a[href="/admin/updates"]')).toHaveCount(0);
			await expect(userPage.locator('a[href="/admin/actions"]')).toHaveCount(0);

			await userPage.goto('/admin/settings');
			await expect(userPage.locator('button[role="tab"]:has-text("Confidentialité")')).toHaveCount(
				0
			);
			await expect(
				userPage.locator('button[role="tab"]:has-text("Médias et stockage")')
			).toHaveCount(0);

			// Les API critiques sont refusées en 403 au co-admin
			const backupExportRes = await userPage.request.get('/api/admin/backups/export');
			expect(backupExportRes.status()).toBe(403);

			const backupStatusRes = await userPage.request.get('/api/admin/backups/status');
			expect(backupStatusRes.status()).toBe(403);

			// Le co-admin ne peut ni bannir l'owner ni nommer quelqu'un admin
			const banOwnerRes = await userPage.request.patch(`/api/admin/users/${ownerUser!.id}`, {
				data: { isBanned: true }
			});
			expect(banOwnerRes.status()).toBe(403);

			const escalateRes = await userPage.request.patch(`/api/admin/users/${ownerUser!.id}`, {
				data: { role: 'user' }
			});
			expect(escalateRes.status()).toBe(403);

			// La suppression définitive de compte côté admin n'existe plus (405 Method Not Allowed)
			const deleteRes = await adminPage.request.delete(`/api/admin/users/${stdUser!.id}`, {
				headers: { Origin: new URL(adminPage.url()).origin }
			});
			expect(deleteRes.status()).toBe(405);
		} finally {
			// L'owner révoque le rôle admin pour laisser l'état propre
			await adminPage.request.patch(`/api/admin/users/${stdUser!.id}`, {
				data: { role: 'user' }
			});
		}
	});
});
