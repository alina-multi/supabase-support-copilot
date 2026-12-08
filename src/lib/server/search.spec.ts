import { describe, it, expect } from 'vitest';
import { buildIndex, search } from './search';
import type { Doc } from './docs';

const doc = (id: string, title: string, content: string): Doc => ({ id, title, content, url: `https://x/${id}` });
const docs = [
	doc('auth/github', 'Sign in with GitHub', 'Create a GitHub OAuth app and set the callback URL.'),
	doc('storage/upload', 'Uploading files', 'Use the storage client to upload files to a bucket.'),
	doc('db/rls', 'Row Level Security', 'Policies restrict which rows a user can read.')
];

describe('search', () => {
	const index = buildIndex(docs);
	it('ranks the page that matches the question first', () => {
		expect(search(index, docs, 'GitHub OAuth callback')[0].doc.id).toBe('auth/github');
	});
	it('respects k', () => {
		expect(search(index, docs, 'files user GitHub', 2)).toHaveLength(2);
	});
	it('returns nothing when no word matches', () => {
		expect(search(index, docs, 'kubernetes')).toEqual([]);
	});
});
