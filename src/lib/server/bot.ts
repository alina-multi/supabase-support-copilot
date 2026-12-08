// Wires the pieces together: load docs once, then search -> answer for each question.
import type Anthropic from '@anthropic-ai/sdk';
import type MiniSearch from 'minisearch';
import { loadDocs, type Doc } from './docs';
import { buildIndex, search } from './search';
import { answerQuestion, type AnswerResult } from './answer';

export const DEFAULT_DOCS_DIR = 'data/supabase/apps/docs/content/guides';
export const TOP_K = 5;

let cache: { docs: Doc[]; index: MiniSearch<Doc> } | null = null;

function getIndex(docsDir: string) {
	if (!cache) {
		const docs = loadDocs(docsDir);
		cache = { docs, index: buildIndex(docs) };
	}
	return cache;
}

export async function ask(
	question: string,
	opts: { docsDir?: string; client?: Anthropic } = {}
): Promise<AnswerResult> {
	const { docs, index } = getIndex(opts.docsDir ?? process.env.DOCS_DIR ?? DEFAULT_DOCS_DIR);
	const hits = search(index, docs, question, TOP_K);
	return answerQuestion(question, hits, opts.client);
}
