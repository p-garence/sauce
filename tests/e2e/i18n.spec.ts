import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { getKey, registerNewUser } from './helpers';

test.describe
	.serial('Internationalisation (i18n) : Préférence utilisateur & langue par défaut instance', () => {
	let adminContext: BrowserContext;
	let adminPage: Page;
	let userContext: BrowserContext;
	let userPage: Page;

	test.beforeAll(async ({ browser }) => {
		// 1. Connexion du compte administrateur
		adminContext = await browser.newContext();
		adminPage = await adminContext.newPage();
		await adminPage.goto('/login', { waitUntil: 'networkidle' });
		await adminPage.fill('input#identifier', 'admin@admin.com');
		await adminPage.fill('input#secretKey', 'password123');
		await adminPage.click('button[type="submit"]:has-text("Se connecter")');
		await adminPage.waitForURL(/.*\/flux/);

		// 2. Création d'un utilisateur standard
		userContext = await browser.newContext();
		userPage = await userContext.newPage();
		await registerNewUser(userPage, getKey(20), {
			name: 'Utilisateur i18n'
		});
	});

	test.afterAll(async () => {
		await adminContext?.close();
		await userContext?.close();
	});

	test('1. Changement de langue instantané dans Paramètres > Personnalisation et persistance après F5', async () => {
		await userPage.goto('/parametres', { waitUntil: 'networkidle' });
		await userPage.locator('button.tab-btn:has-text("Personnalisation")').click();

		const localeSelect = userPage.locator('select#user-locale-select');
		await expect(localeSelect).toBeVisible();

		// Passage en anglais sans rechargement
		await localeSelect.selectOption('en');
		await expect(userPage.locator('button.tab-btn:has-text("Personalization")')).toBeVisible();
		await expect(userPage.locator('h2:has-text("Interface language")')).toBeVisible();
		await expect(userPage.locator('html')).toHaveAttribute('lang', 'en');

		// Persistance après rechargement complet (F5)
		await userPage.reload({ waitUntil: 'networkidle' });
		await expect(userPage.locator('html')).toHaveAttribute('lang', 'en');
		await expect(userPage.locator('button.tab-btn:has-text("Personalization")')).toBeVisible();

		// Retour en français
		await userPage.locator('button.tab-btn:has-text("Personalization")').click();
		await userPage.locator('select#user-locale-select').selectOption('fr');
		await expect(userPage.locator('button.tab-btn:has-text("Personnalisation")')).toBeVisible();
		await expect(userPage.locator('html')).toHaveAttribute('lang', 'fr');
	});

	test('2. Sélecteur de langue visiteur sur /login et réglage admin dans /admin/settings', async ({
		browser
	}) => {
		// Un visiteur anonyme peut basculer la langue sur /login (cookie sauce_locale) sans impacter les autres tests
		const visitorContext = await browser.newContext();
		const visitorPage = await visitorContext.newPage();
		try {
			await visitorPage.goto('/login', { waitUntil: 'networkidle' });
			const loginLocaleSelect = visitorPage.locator('select[aria-label]');
			await expect(loginLocaleSelect).toBeVisible();
			await loginLocaleSelect.selectOption('en');
			await expect(visitorPage.locator('html')).toHaveAttribute('lang', 'en');
			await expect(visitorPage.locator('button[type="submit"]')).toContainText('Sign in');

			// Persistance du cookie au rechargement
			await visitorPage.reload({ waitUntil: 'networkidle' });
			await expect(visitorPage.locator('html')).toHaveAttribute('lang', 'en');
			await expect(visitorPage.locator('button[type="submit"]')).toContainText('Sign in');
		} finally {
			await visitorContext.close();
		}

		// L'administrateur dispose bien du sélecteur de langue par défaut (fr, en, auto) dans /admin/settings
		await adminPage.goto('/admin/settings', { waitUntil: 'networkidle' });
		const defaultLocaleSelect = adminPage.locator('select#defaultLocale');
		await expect(defaultLocaleSelect).toBeVisible();
		await expect(defaultLocaleSelect.locator('option[value="fr"]')).toHaveCount(1);
		await expect(defaultLocaleSelect.locator('option[value="en"]')).toHaveCount(1);
		await expect(defaultLocaleSelect.locator('option[value="auto"]')).toHaveCount(1);
	});
});
