// Baseline answer step: one Claude call, docs passed as documents, Claude's built-in citations on.
import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { SearchHit } from './search';

export const MODEL = 'claude-opus-5-5';
export const PROMPT_VERSION = 'baseline-v1'; // bump on every prompt change, saved with each run
export const MAX_DOC_CHARS = 30_000; // ~7.5k tokens per page, keeps one request under ~40k tokens

export const SYSTEM_PROMPT = `You are a support assistant for Supabase. A developer asked a question.
Answer using only the documentation pages provided. If they do not contain the answer, say so plainly and suggest the developer contact Supabase support, instead of guessing.
Be concise: the likely cause first, then the fix as steps.
Never ask the developer to share secrets (keys, passwords, tokens), and do not repeat private details from their question such as project IDs or URLs.`;

export interface Source {
	title: string;
	url: string;
	quotes: string[]; // exact text Claude cited from that page
}

export interface AnswerResult {
	answer: string;
	sources: Source[]; // pages Claude actually cited
	retrieved: { title: string; url: string; score: number; truncated: boolean }[]; // pages we gave it
	model: string;
	promptVersion: string;
	stopReason: string | null;
	usage: { input_tokens: number; output_tokens: number };
	latencyMs: number;
}

/** Builds the user message: one document block per retrieved page, then the question. */
export function buildContent(question: string, hits: SearchHit[]) {
	return [
		...hits.map((h) => ({
			type: 'document' as const,
			source: {
				type: 'text' as const,
				media_type: 'text/plain' as const,
				data: h.doc.content.slice(0, MAX_DOC_CHARS)
			},
			title: h.doc.title,
			context: h.doc.url,
			citations: { enabled: true }
		})),
		{ type: 'text' as const, text: `Developer question:\n${question}` }
	];
}

/** Reads Claude's reply: joins the text and groups citations by the page they point to. */
export function extractAnswer(message: Pick<BetaMessage, 'content'>, hits: SearchHit[]) {
	let answer = '';
	const byUrl = new Map<string, Source>();
	for (const block of message.content) {
		if (block.type !== 'text') continue;
		answer += block.text;
		for (const c of block.citations ?? []) {
			if (c.type !== 'char_location') continue;
			const hit = hits[c.document_index];
			if (!hit) continue; // defensive: index outside what we sent
			const src = byUrl.get(hit.doc.url) ?? { title: hit.doc.title, url: hit.doc.url, quotes: [] };
			src.quotes.push(c.cited_text.trim());
			byUrl.set(hit.doc.url, src);
		}
	}
	return { answer: answer.trim(), sources: [...byUrl.values()] };
}

export async function answerQuestion(
	question: string,
	hits: SearchHit[],
	client: Anthropic = new Anthropic()
): Promise<AnswerResult> {
	const started = Date.now();
	const message = await client.beta.messages.create({
		model: MODEL,
		max_tokens: 16000,
		output_config: { effort: 'medium' },
		betas: ['server-side-fallback-2026-07-01'],
		fallbacks: 'default', // if the model declines, the API retries on a fallback model
		system: SYSTEM_PROMPT,
		messages: [{ role: 'user', content: buildContent(question, hits) }]
	});
	const { answer, sources } = extractAnswer(message, hits);
	return {
		answer,
		sources,
		retrieved: hits.map((h) => ({
			title: h.doc.title,
			url: h.doc.url,
			score: Math.round(h.score * 100) / 100,
			truncated: h.doc.content.length > MAX_DOC_CHARS
		})),
		model: message.model,
		promptVersion: PROMPT_VERSION,
		stopReason: message.stop_reason,
		usage: { input_tokens: message.usage.input_tokens, output_tokens: message.usage.output_tokens },
		latencyMs: Date.now() - started
	};
}
