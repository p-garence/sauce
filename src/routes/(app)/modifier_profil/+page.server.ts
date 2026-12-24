import { fail, redirect } from '@sveltejs/kit';
import { requireSession } from '#lib/server/auth.ts';
import { updateUserProfile } from '#lib/server/users.ts';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { sessionUser } = await parent();
	if (!sessionUser) throw redirect(302, '/login');

	return {
		profile: {
			username: sessionUser.username || '',
			createdAt: sessionUser.createdAt,
			image: sessionUser.image || '',
			name: sessionUser.name || '',
			email: sessionUser.email || '',
			bio: sessionUser.bio || '',
			site: sessionUser.site || '',
			genre: sessionUser.genre || '',
			age: sessionUser.age || '',
			contactEmail: sessionUser.contactEmail || '',
			visibility: sessionUser.profileVisibility || {
				bio: true,
				site: false,
				age: false,
				genre: false,
				contactEmail: false,
				requireFollowRequest: false,
				requireMessageApproval: false,
				showFollowers: true,
				showFollowing: true,
				allowMentions: true
			}
		}
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		const session = await requireSession(request);
		const formData = await request.formData();

		const name = String(formData.get('name') || '');
		const email = String(formData.get('email') || '');
		const bio = String(formData.get('bio') || '');
		const rawSite = String(formData.get('site') || '').trim();
		const genre = String(formData.get('genre') || '');
		const age = String(formData.get('age') || '').trim();
		const contactEmail = String(formData.get('contactEmail') || '');
		const avatarUrl = String(formData.get('avatarUrl') || '').trim();

		let safeSite: string | null = null;
		if (rawSite) {
			const candidate = /^https?:\/\//i.test(rawSite) ? rawSite : `https://${rawSite}`;
			try {
				const parsedUrl = new URL(candidate);
				if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
					return fail(400, { message: 'URL du site invalide.' });
				}
				safeSite = parsedUrl.toString();
			} catch {
				return fail(400, { message: 'URL du site invalide.' });
			}
		}

		try {
			const result = await updateUserProfile(session.user.id, session.user.email, {
				name,
				email,
				bio,
				safeSite,
				genre,
				age,
				contactEmail,
				avatarUrl,
				showBio: formData.has('show_bio'),
				showSite: formData.has('show_site'),
				showAge: formData.has('show_age'),
				showGenre: formData.has('show_genre'),
				showContactEmail: formData.has('show_contactEmail')
			});

			if (!result.ok) {
				return fail(result.status, { message: result.message });
			}

			return { success: true };
		} catch (error) {
			console.error('Erreur lors de la modification:', error);
			return fail(500, { message: 'Erreur lors de la sauvegarde.' });
		}
	}
};
