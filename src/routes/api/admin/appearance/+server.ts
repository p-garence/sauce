import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertAdmin } from '$lib/server/admin';
import { getInstanceSettings } from '$lib/server/instanceSettings';

export const GET: RequestHandler = async ({ locals }) => {
	assertAdmin(locals.user);
	const settings = await getInstanceSettings();
	return json({ settings });
};
