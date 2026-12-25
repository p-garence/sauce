import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getInstanceIconUrls } from '#lib/utils/instanceIcon.ts';

const mockState = vi.hoisted(() => ({
	uploadDir: ''
}));

vi.mock('#lib/server/media/config.ts', () => ({
	get UPLOAD_DIR() {
		return mockState.uploadDir;
	}
}));

vi.mock('#lib/server/media/instanceQuota.ts', () => ({
	invalidateStorageUsageCache: vi.fn()
}));

import {
	INSTANCE_ICON_FILES,
	isInstanceIconFilename,
	removeInstanceIcon,
	saveInstanceIcon
} from './instanceIcon.ts';

describe('instanceIcon — génération, suppression et résolution URLs', () => {
	beforeAll(async () => {
		mockState.uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sauce-icon-test-'));
	});

	afterAll(async () => {
		if (mockState.uploadDir) {
			await fs.rm(mockState.uploadDir, { recursive: true, force: true });
		}
	});

	it('résout les URLs par défaut puis personnalisées avec conservation du cache-buster', () => {
		const defaults = getInstanceIconUrls(null);
		expect(defaults.hasCustomIcon).toBe(false);
		expect(defaults.faviconHref).toBe('/favicon.svg');
		expect(defaults.appleTouchIconHref).toBe('/apple-touch-icon.png');
		expect(defaults.icon192).toBe('/icon-192.png');
		expect(defaults.icon512).toBe('/icon-512.png');

		const custom = getInstanceIconUrls('/media/instance-icon-512.png?v=1735000000');
		expect(custom.hasCustomIcon).toBe(true);
		expect(custom.faviconHref).toBe('/media/instance-icon-192.png?v=1735000000');
		expect(custom.faviconType).toBe('image/png');
		expect(custom.appleTouchIconHref).toBe('/media/instance-icon-180.png?v=1735000000');
		expect(custom.icon512).toBe('/media/instance-icon-512.png?v=1735000000');
	});

	it('filtre strictement les noms de fichiers icône autorisés', () => {
		expect(isInstanceIconFilename('instance-icon-512.png')).toBe(true);
		expect(isInstanceIconFilename('instance-icon-192.png')).toBe(true);
		expect(isInstanceIconFilename('instance-icon-180.png')).toBe(true);
		expect(isInstanceIconFilename('avatar-123.webp')).toBe(false);
		expect(isInstanceIconFilename('../etc/passwd')).toBe(false);
	});

	it('génère les 3 PNG redimensionnés (512, 192, 180) puis les supprime proprement', async () => {
		const pngBuffer = await sharp({
			create: {
				width: 64,
				height: 64,
				channels: 4,
				background: { r: 20, g: 120, b: 220, alpha: 1 }
			}
		})
			.png()
			.toBuffer();

		const file = new File([new Uint8Array(pngBuffer)], 'logo.png', { type: 'image/png' });
		const url = await saveInstanceIcon(file);

		expect(url).toMatch(/^\/media\/instance-icon-512\.png\?v=\d+$/);

		const expectedDims: Record<string, number> = {
			'instance-icon-512.png': 512,
			'instance-icon-192.png': 192,
			'instance-icon-180.png': 180
		};

		for (const filename of INSTANCE_ICON_FILES) {
			const meta = await sharp(path.join(mockState.uploadDir, filename)).metadata();
			expect(meta.format).toBe('png');
			expect(meta.width).toBe(expectedDims[filename]);
			expect(meta.height).toBe(expectedDims[filename]);
		}

		await removeInstanceIcon();
		for (const filename of INSTANCE_ICON_FILES) {
			await expect(fs.access(path.join(mockState.uploadDir, filename))).rejects.toThrow();
		}
	});

	it('rejette un fichier non-image', async () => {
		const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
		await expect(saveInstanceIcon(badFile)).rejects.toThrow(/image/i);
	});
});
