// Wires the pieces together: load docs once (cut into sections), then search -> answer for each question.
import type Anthropic from '@anthropic-ai/sdk';
import type MiniSearch from 'minisearch';
import { loadChunks, type Doc } from './docs';
import { buildIndex, retrieve, type RetrieveOptions } from './search';
import { answerQuestion, type AnswerResult } from './answer';

export const DEFAULT_DOCS_DIR = 'data/supabase/apps/docs/content/guides';
// How much documentation each question gets. Chosen with the free check (scripts/check-retrieval.ts).
// 8 hits + the section before and after each hit (same page), at most 16 sections / ~20k tokens.
// Free check on 30 questions: needed sentence sent 6/19 -> 8/19, docs ~8.2k -> ~11.9k tokens.
export const RETRIEVAL: RetrieveOptions = { topK: 8, neighbors: true, maxChunks: 16, maxChars: 80_000 };

let cache: { docs: Doc[]; index: MiniSearch<Doc> } | null = null;

export function getIndex(docsDir: string) {
	if (!cache) {
		const docs = loadChunks(docsDir);
		cache = { docs, index: buildIndex(docs) };
	}
	return cache;
}

export async function ask(
	question: string,
	opts: { docsDir?: string; client?: Anthropic } = {}
): Promise<AnswerResult> {
	const { docs, index } = getIndex(opts.docsDir ?? process.env.DOCS_DIR ?? DEFAULT_DOCS_DIR);
	const hits = retrieve(index, docs, question, RETRIEVAL);
	return answerQuestion(question, hits, opts.client);
}
