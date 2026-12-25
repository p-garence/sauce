import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });
const TEST_DATABASE_URL = (process.env.DATABASE_URL || '').replace(
	/\/[^/?]+(\?.*)?$/,
	'/social_test$1'
);

export default defineConfig({
	testDir: '../audit',
	timeout: 180 * 1000,
	workers: 1, // 1 seul worker pour que le port CDP 9222 ne soit pas en conflit

	globalSetup: '../e2e/global-setup.ts',

	use: {
		baseURL: 'http://localhost:4173',
		trace: 'on-first-retry'
	},

	webServer: {
		command: 'npm run build && npx vite preview --port 4173 --strictPort --bypass-lock',
		cwd: process.cwd(),
		port: 4173,
		timeout: 120 * 1000,
		reuseExistingServer: !process.env.CI,
		stdout: 'ignore',
		stderr: 'pipe',
		env: {
			DATABASE_URL: TEST_DATABASE_URL,
			ORIGIN: 'http://localhost:4173'
		}
	},

	projects: [
		{
			name: 'setup',
			testDir: '../e2e',
			testMatch: /admin\.setup\.ts/
		},
		{
			name: 'lighthouse',
			use: {
				...devices['Desktop Chrome'],
				launchOptions: {
					args: ['--remote-debugging-port=9222']
				}
			},
			dependencies: ['setup']
		}
	]
});
