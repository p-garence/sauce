import { describe, it, expect } from 'vitest';
import { isUserProfilePublic, sanitizeUserForViewer } from './permissions';

const sampleUser = {
	id: 'user-1',
	username: 'alice',
	name: 'Alice',
	image: '/media/alice.webp',
	email: 'alice@example.com',
	createdAt: new Date('2025-01-01T00:00:00Z'),
	role: 'user',
	followersCount: 42,
	followingCount: 15,
	bio: 'Ma bio publique',
	site: 'https://alice.example.com',
	age: '29',
	genre: 'elle',
	contactEmail: 'contact@alice.example.com',
	profileVisibility: {
		isPublicProfile: false,
		bio: true,
		site: true,
		age: true,
		genre: true,
		contactEmail: true,
		requireFollowRequest: true,
		requireMessageApproval: false,
		showFollowers: true,
		showFollowing: true,
		allowMentions: true
	}
};

describe('isUserProfilePublic', () => {
	it('retourne true par défaut si absent ou null', () => {
		expect(isUserProfilePublic(null)).toBe(true);
		expect(isUserProfilePublic(undefined)).toBe(true);
		expect(isUserProfilePublic({})).toBe(true);
		expect(isUserProfilePublic({ isPublicProfile: true })).toBe(true);
	});

	it('retourne false uniquement si isPublicProfile === false', () => {
		expect(isUserProfilePublic({ isPublicProfile: false })).toBe(false);
	});
});

describe('sanitizeUserForViewer (profil privé)', () => {
	it('masque bio, liens, démographie et compteurs pour un non-abonné sur un profil privé', () => {
		const res = sanitizeUserForViewer(sampleUser, 'viewer-2', { isFollowing: false });
		expect(res.bio).toBeNull();
		expect(res.site).toBeNull();
		expect(res.age).toBeNull();
		expect(res.genre).toBeNull();
		expect(res.contactEmail).toBeNull();
		expect(res.followersCount).toBe(0);
		expect(res.followingCount).toBe(0);
		expect(res.profileVisibility?.isPublicProfile).toBe(false);
		expect(res.profileVisibility?.showFollowers).toBe(false);
		expect(res.profileVisibility?.showFollowing).toBe(false);
	});

	it('expose les champs autorisés pour un abonné accepté sur un profil privé', () => {
		const res = sanitizeUserForViewer(sampleUser, 'viewer-2', { isFollowing: true });
		expect(res.bio).toBe('Ma bio publique');
		expect(res.site).toBe('https://alice.example.com');
		expect(res.followersCount).toBe(42);
		expect(res.followingCount).toBe(15);
		expect(res.profileVisibility?.showFollowers).toBe(true);
	});

	it('retourne le profil complet pour son propre propriétaire', () => {
		const res = sanitizeUserForViewer(sampleUser, 'user-1');
		expect(res.bio).toBe('Ma bio publique');
		expect(res.followersCount).toBe(42);
	});
});
