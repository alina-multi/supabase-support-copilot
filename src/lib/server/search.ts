// Keyword search (BM25-style ranking) over doc sections, all in memory. Section titles include the page title.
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

export interface RetrieveOptions {
	topK: number; // how many sections the search picks
	neighbors: boolean; // also send the section just before and after each hit, from the same page
	maxChunks: number; // cap on sections sent, hits first
	maxChars: number; // cap on total docs text sent
}

const pageOf = (d: Doc) => d.id.split('#')[0];

/**
 * Search, then widen each hit with its neighbour sections on the same page.
 * Why: the error analysis found the right page but the wrong section (e.g. Vault intro sent,
 * the decrypted_secrets section next to it not). Neighbours fix that without new search tech.
 * Hits keep priority: neighbours are added only while the caps allow. Each page's sections
 * are returned together, in page order, so Claude reads them as they appear in the docs.
 */
export function retrieve(index: MiniSearch<Doc>, docs: Doc[], query: string, opts: RetrieveOptions): SearchHit[] {
	const hits = search(index, docs, query, opts.topK);
	if (!opts.neighbors) return hits;
	const pos = new Map(docs.map((d, i) => [d.id, i]));
	const picked = new Map<string, SearchHit>(); // id -> hit, insertion = priority
	let chars = 0;
	const add = (doc: Doc, score: number) => {
		if (picked.has(doc.id) || picked.size >= opts.maxChunks) return;
		if (chars + doc.content.length > opts.maxChars && picked.size > 0) return;
		picked.set(doc.id, { doc, score });
		chars += doc.content.length;
	};
	for (const h of hits) add(h.doc, h.score); // all hits first
	for (const h of hits) {
		const i = pos.get(h.doc.id)!;
		for (const j of [i - 1, i + 1]) {
			const n = docs[j];
			if (n && pageOf(n) === pageOf(h.doc)) add(n, 0); // score 0 marks "neighbour, not a search hit"
		}
	}
	// Group by page (pages ordered by their best hit), sections in page order.
	const pageRank = new Map<string, number>();
	for (const h of picked.values()) if (!pageRank.has(pageOf(h.doc))) pageRank.set(pageOf(h.doc), pageRank.size);
	return [...picked.values()].sort(
		(a, b) => pageRank.get(pageOf(a.doc))! - pageRank.get(pageOf(b.doc))! || pos.get(a.doc.id)! - pos.get(b.doc.id)!
	);
}
