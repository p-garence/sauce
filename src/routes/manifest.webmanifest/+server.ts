/**
 * @module routes/manifest.webmanifest/+server
 * @description Génère dynamiquement le manifeste PWA avec le nom et la description de l'instance.
 */
import type { RequestHandler } from './$types';
import { getInstanceSettings } from '#lib/server/instance/instanceSettings.ts';
import { getInstanceIconUrls } from '#lib/utils/instanceIcon.ts';

export const GET: RequestHandler = async () => {
	const settings = await getInstanceSettings();
	const name = settings.generalSettings.instanceName?.trim() || 'Sauce et Ail';
	const description =
		settings.generalSettings.instanceDescription?.trim() || `Réseau social ${name}`;
	const { icon192, icon512 } = getInstanceIconUrls(settings.generalSettings.instanceIconUrl);

	const manifest = {
		id: '/',
		name,
		short_name: name,
		description,
		start_url: '/',
		scope: '/',
		display: 'standalone',
		launch_handler: {
			client_mode: 'focus-existing'
		},
		orientation: 'portrait',
		background_color: '#121212',
		theme_color: '#121212',
		icons: [
			{
				src: icon192,
				sizes: '192x192',
				type: 'image/png'
			},
			{
				src: icon512,
				sizes: '512x512',
				type: 'image/png'
			},
			{
				src: icon512,
				sizes: '512x512',
				type: 'image/png',
				purpose: 'maskable'
			}
		]
	};

	return new Response(JSON.stringify(manifest, null, 2), {
		headers: {
			'Content-Type': 'application/manifest+json; charset=utf-8',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
