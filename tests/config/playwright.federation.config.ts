import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

const BASE_DB_URL = process.env.DATABASE_URL || '';
const TEST_DB_A = BASE_DB_URL.replace(/\/[^/?]+(\?.*)?$/, '/social_test_fed_a$1');
const TEST_DB_B = BASE_DB_URL.replace(/\/[^/?]+(\?.*)?$/, '/social_test_fed_b$1');

export default defineConfig({
	testDir: '../e2e-federation',
	fullyParallel: false,
	workers: 1,
	timeout: 60 * 1000,

	globalSetup: '../e2e-federation/global-setup.ts',

	use: {
		baseURL: 'http://localhost:4174',
		trace: 'on-first-retry'
	},

	webServer: [
		{
			command: 'npx vite preview --port 4174 --strictPort --bypass-lock',
			cwd: process.cwd(),
			port: 4174,
			timeout: 120 * 1000,
			reuseExistingServer: false,
			stdout: 'ignore',
			stderr: 'pipe',
			env: {
				DATABASE_URL: TEST_DB_A,
				ORIGIN: 'http://localhost:4174',
				HOST_DATA_PATH: './data_test_fed_a',
				FEDERATION_ALLOW_LOCAL: 'true'
			}
		},
		{
			command: 'npx vite preview --port 4175 --strictPort --bypass-lock',
			cwd: process.cwd(),
			port: 4175,
			timeout: 120 * 1000,
			reuseExistingServer: false,
			stdout: 'ignore',
			stderr: 'pipe',
			env: {
				DATABASE_URL: TEST_DB_B,
				ORIGIN: 'http://localhost:4175',
				HOST_DATA_PATH: './data_test_fed_b',
				FEDERATION_ALLOW_LOCAL: 'true'
			}
		}
	],

	projects: [
		{
			name: 'federation-chromium',
			use: { ...devices['Desktop Chrome'] }
		}
	]
});
