import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { getKey, registerNewUser, type RegisteredUser } from '../e2e/helpers';

const BASE_URL = 'http://localhost:4173';
const REPORTS_DIR = path.resolve(process.cwd(), 'reports/lighthouse');

interface AuditSummaryRow {
	reportName: string;
	requestedPath: string;
	finalPath: string;
	performance: number;
	accessibility: number;
	bestPractices: number;
	seo: number;
	lcp: string;
	tbt: string;
	cls: string;
	totalBytesKb: number;
	issues: string[];
}

const summaryRows: AuditSummaryRow[] = [];

async function runLighthouseAudit(options: {
	url: string;
	expectedPath: string;
	reportName: string;
	cookieHeader?: string;
}) {
	const { url, expectedPath, reportName, cookieHeader } = options;

	// Import dynamique de lighthouse
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const lighthouseModule: any = await import('lighthouse');
	const lighthouse = lighthouseModule.default || lighthouseModule;

	const flags: Record<string, unknown> = {
		port: 9222,
		output: 'html',
		logLevel: 'error',
		onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
		disableStorageReset: Boolean(cookieHeader)
	};

	if (cookieHeader) {
		flags.extraHeaders = { Cookie: cookieHeader };
	}

	const result = await lighthouse(url, flags);
	expect(result, `Lighthouse n'a retourné aucun résultat pour ${url}`).toBeDefined();

	const lhr = result.lhr;
	const finalUrl = new URL(lhr.finalDisplayedUrl || lhr.finalUrl || url);
	expect(
		finalUrl.pathname,
		`Redirection inattendue pendant l'audit de ${expectedPath} (reçu ${finalUrl.pathname})`
	).toBe(expectedPath);

	if (result.report) {
		fs.mkdirSync(REPORTS_DIR, { recursive: true });
		fs.writeFileSync(path.join(REPORTS_DIR, `${reportName}.html`), result.report as string);
	}

	const scoreOf = (cat: string) => Math.round((lhr.categories[cat]?.score ?? 0) * 100);
	const audits = lhr.audits || {};
	const issues: string[] = [];

	for (const catId of ['performance', 'accessibility', 'best-practices', 'seo']) {
		const cat = lhr.categories[catId];
		for (const ref of cat?.auditRefs || []) {
			if (!ref.weight) continue;
			const a = audits[ref.id];
			if (a && a.score !== null && a.score < 0.9) {
				issues.push(
					`[${catId}] ${ref.id}: ${a.title}${a.displayValue ? ` (${a.displayValue})` : ''}`
				);
			}
		}
	}

	const row: AuditSummaryRow = {
		reportName,
		requestedPath: expectedPath,
		finalPath: finalUrl.pathname,
		performance: scoreOf('performance'),
		accessibility: scoreOf('accessibility'),
		bestPractices: scoreOf('best-practices'),
		seo: scoreOf('seo'),
		lcp: audits['largest-contentful-paint']?.displayValue || '-',
		tbt: audits['total-blocking-time']?.displayValue || '-',
		cls: audits['cumulative-layout-shift']?.displayValue || '-',
		totalBytesKb: Math.round((audits['total-byte-weight']?.numericValue || 0) / 1024),
		issues
	};

	summaryRows.push(row);

	console.log(`\n📊 [${reportName}] ${finalUrl.pathname}`);
	console.log(
		`   Perf: ${row.performance} | A11y: ${row.accessibility} | BP: ${row.bestPractices} | SEO: ${row.seo}`
	);
	console.log(
		`   LCP: ${row.lcp} | TBT: ${row.tbt} | CLS: ${row.cls} | Poids: ${row.totalBytesKb} Ko`
	);
	if (issues.length > 0) {
		for (const issue of issues.slice(0, 6)) {
			console.log(`   - ${issue}`);
		}
	}

	return result;
}

async function seedSamplePosts(page: Page) {
	const samples = [
		'Bienvenue sur le fil de test Lighthouse ! #audit #perf',
		'Deuxième publication publique pour mesurer le rendu réaliste du flux et du profil. #sauce',
		'Troisième publication avec un peu plus de contenu texte afin de vérifier le LCP, le CLS et le temps de blocage du thread principal. #lighthouse'
	];

	for (const text of samples) {
		await page.goto('/publier', { waitUntil: 'networkidle' });
		await page.fill('.text-slide-input', text);
		const selectVis = page.locator('.setting-row select, select[name="visibility"]').first();
		if (await selectVis.isVisible()) {
			await selectVis.selectOption('public');
		}
		await page.locator('button[type="submit"]:has-text("Publier")').click();
		await page.waitForURL(/\/flux/, { timeout: 15000 });
	}
}

test.describe.serial('Audit de Performance & Qualité (Lighthouse)', () => {
	let page: Page;
	let user: RegisteredUser;
	let sessionCookieHeader = '';

	test.beforeAll(async ({ browser }) => {
		page = await browser.newPage();
	});

	test.afterAll(async () => {
		fs.mkdirSync(REPORTS_DIR, { recursive: true });
		fs.writeFileSync(
			path.join(REPORTS_DIR, 'summary.json'),
			JSON.stringify(
				{
					generatedAt: new Date().toISOString(),
					pages: summaryRows
				},
				null,
				2
			)
		);

		console.log(
			'\n================================================================================'
		);
		console.log('🏁 SYNTHÈSE LIGHTHOUSE (reports/lighthouse/summary.json)');
		console.log('================================================================================');
		for (const r of summaryRows) {
			console.log(
				`${r.reportName.padEnd(14)} | Perf ${String(r.performance).padStart(3)} | A11y ${String(r.accessibility).padStart(3)} | BP ${String(r.bestPractices).padStart(3)} | SEO ${String(r.seo).padStart(3)} | LCP ${r.lcp.padStart(6)} | TBT ${r.tbt.padStart(6)} | ${r.totalBytesKb} Ko`
			);
		}
		console.log(
			'================================================================================\n'
		);

		await page?.close();
	});

	test('1. Audit Lighthouse : /login (Public)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/login`,
			expectedPath: '/login',
			reportName: '1-login'
		});
	});

	test('2. Inscription + génération de publications réalistes', async () => {
		const userKey = getKey(4);
		user = await registerNewUser(page, userKey, {
			name: 'Audit Lighthouse',
			bio: 'Compte dédié aux mesures Lighthouse de performance et accessibilité.'
		});
		await seedSamplePosts(page);

		const cookies = await page.context().cookies(BASE_URL);
		sessionCookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
		expect(sessionCookieHeader.length).toBeGreaterThan(0);
	});

	test('3. Audit Lighthouse : /public (Visiteur non connecté)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/public`,
			expectedPath: '/public',
			reportName: '2-public'
		});
	});

	test("4. Audit Lighthouse : /flux (Fil d'actualité authentifié)", async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/flux`,
			expectedPath: '/flux',
			reportName: '3-flux',
			cookieHeader: sessionCookieHeader
		});
	});

	test('5. Audit Lighthouse : /explorer (Authentifié)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/explorer`,
			expectedPath: '/explorer',
			reportName: '4-explorer',
			cookieHeader: sessionCookieHeader
		});
	});

	test('6. Audit Lighthouse : /publier (Éditeur authentifié)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/publier`,
			expectedPath: '/publier',
			reportName: '5-publier',
			cookieHeader: sessionCookieHeader
		});
	});

	test('7. Audit Lighthouse : /chat (Messagerie authentifiée)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/chat`,
			expectedPath: '/chat',
			reportName: '6-chat',
			cookieHeader: sessionCookieHeader
		});
	});

	test('8. Audit Lighthouse : /profil/[username] (Authentifié)', async () => {
		const profilePath = `/profil/${user.username}`;
		await runLighthouseAudit({
			url: `${BASE_URL}${profilePath}`,
			expectedPath: profilePath,
			reportName: '7-profil',
			cookieHeader: sessionCookieHeader
		});
	});

	test('9. Audit Lighthouse : /parametres (Authentifié)', async () => {
		await runLighthouseAudit({
			url: `${BASE_URL}/parametres`,
			expectedPath: '/parametres',
			reportName: '8-parametres',
			cookieHeader: sessionCookieHeader
		});
	});
});
