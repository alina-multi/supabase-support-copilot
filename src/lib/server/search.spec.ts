import { describe, it, expect } from 'vitest';
import { buildIndex, search, retrieve } from './search';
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

describe('retrieve with neighbour sections', () => {
	// One page cut into 4 sections (in page order), plus another page.
	const vault = ['intro', 'create', 'read', 'rotate'].map((s) =>
		doc(`db/vault#${s}`, `Vault > ${s}`, s === 'create' ? 'Store an encrypted secret in Vault.' : `Vault ${s} section text.`)
	);
	const other = doc('auth/keys', 'API keys', 'Secret keys are not JWTs.');
	const all = [...vault, other];
	const index = buildIndex(all);
	const opts = { topK: 1, neighbors: true, maxChunks: 10, maxChars: 10_000 };

	it('adds the section before and after a hit, in page order', () => {
		const ids = retrieve(index, all, 'store encrypted secret', opts).map((h) => h.doc.id);
		expect(ids).toEqual(['db/vault#intro', 'db/vault#create', 'db/vault#read']);
	});

	it('never pulls a neighbour from another page', () => {
		const ids = retrieve(index, all, 'JWTs', opts).map((h) => h.doc.id);
		expect(ids).toEqual(['auth/keys']); // last doc of db/vault is not its neighbour
	});

	it('does not send a section twice when two hits share a neighbour', () => {
		const ids = retrieve(index, all, 'store encrypted secret rotate', { ...opts, topK: 2 }).map((h) => h.doc.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('keeps search hits first when the cap is reached', () => {
		const ids = retrieve(index, all, 'store encrypted secret', { ...opts, maxChunks: 1 }).map((h) => h.doc.id);
		expect(ids).toEqual(['db/vault#create']);
	});

	it('stops adding neighbours at the text cap', () => {
		const hits = retrieve(index, all, 'store encrypted secret', { ...opts, maxChars: 40 });
		expect(hits.map((h) => h.doc.id)).toEqual(['db/vault#create']);
	});

	it('is plain search when neighbours are off', () => {
		expect(retrieve(index, all, 'store encrypted secret', { ...opts, neighbors: false })).toHaveLength(1);
	});
});
