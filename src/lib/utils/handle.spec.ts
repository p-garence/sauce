import { describe, expect, it } from 'vitest';
import { formatUserHandle, splitUserHandle } from './handle';

describe('formatUserHandle', () => {
	it('ajoute le domaine local pour un compte local sans préfixe @', () => {
		expect(formatUserHandle('alice', 'sauce.delicieux-squelette.xyz')).toBe(
			'alice@sauce.delicieux-squelette.xyz'
		);
		expect(formatUserHandle('@alice', 'https://sauce.delicieux-squelette.xyz/')).toBe(
			'alice@sauce.delicieux-squelette.xyz'
		);
	});

	it('conserve le domaine distant pour un compte fédéré sans préfixe @', () => {
		expect(formatUserHandle('bob@autre.tld', 'sauce.delicieux-squelette.xyz')).toBe(
			'bob@autre.tld'
		);
		expect(formatUserHandle('@bob@autre.tld', 'sauce.delicieux-squelette.xyz')).toBe(
			'bob@autre.tld'
		);
	});

	it('gère les entrées vides ou sans domaine local', () => {
		expect(formatUserHandle(null, 'sauce.tld')).toBe('');
		expect(formatUserHandle('alice', null)).toBe('alice');
	});
});

describe('splitUserHandle', () => {
	it('sépare un compte local sans domaine', () => {
		expect(splitUserHandle('alice')).toEqual({ username: 'alice', domain: null });
		expect(splitUserHandle('@alice')).toEqual({ username: 'alice', domain: null });
	});

	it('sépare un compte distant en pseudo et domaine', () => {
		expect(splitUserHandle('bob@autre.org')).toEqual({ username: 'bob', domain: 'autre.org' });
		expect(splitUserHandle('@bob@autre.org')).toEqual({ username: 'bob', domain: 'autre.org' });
	});

	it('gère les valeurs vides', () => {
		expect(splitUserHandle(null)).toEqual({ username: '', domain: null });
		expect(splitUserHandle('')).toEqual({ username: '', domain: null });
	});
});
