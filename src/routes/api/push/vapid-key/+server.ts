import { json } from '@sveltejs/kit';
import { PUBLIC_VAPID_KEY } from '$app/env/public';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const publicKey = PUBLIC_VAPID_KEY || process.env.PUBLIC_VAPID_KEY || '';

	return json({ publicKey });
};
