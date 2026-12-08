// Baseline retrieval: keyword search (BM25-style ranking) over whole doc pages, all in memory.
import MiniSearch from 'minisearch';
import type { Doc } from './docs';

export interface SearchHit {
	doc: Doc;
	score: number;
}

export function buildIndex(docs: Doc[]): MiniSearch<Doc> {
	const index = new MiniSearch<Doc>({
		fields: ['title', 'content'], // what we search in
		storeFields: ['id'],
		searchOptions: {
			boost: { title: 3 }, // a match in the page title counts 3x
			prefix: true, // "redirect" also matches "redirects"
			fuzzy: 0.1 // tolerate small typos
		}
	});
	index.addAll(docs);
	return index;
}

export function search(index: MiniSearch<Doc>, docs: Doc[], query: string, k = 5): SearchHit[] {
	const byId = new Map(docs.map((d) => [d.id, d]));
	return index
		.search(query, { combineWith: 'OR' })
		.slice(0, k)
		.map((r) => ({ doc: byId.get(r.id as string)!, score: r.score }));
}
