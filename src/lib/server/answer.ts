// Baseline answer step: one Claude call, docs passed as documents, Claude's built-in citations on.
import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { SearchHit } from './search';

export const MODEL = 'claude-sonnet-5-5'; // half the price of Opus 5.5; quality checked with evals
// Bump on every prompt or context change; saved with each run.
// v2: Sonnet 5.5 + doc sections instead of whole pages.
// v3: each section carries its heading path + a line about its page; honest "I couldn't find" wording.
// v4: plus the sections right before and after each search hit (same page), up to 16 sections.
export const PROMPT_VERSION = 'v4';
export const MAX_DOC_CHARS = 30_000; // safety cap only: sections are already split at 6k chars

export const SYSTEM_PROMPT = `You are a support assistant for Supabase. A developer asked a question.
Answer using only the documentation sections provided. You see only a few sections picked by a search, not the whole documentation. If they do not contain the answer, say "I couldn't find this in the documentation sections I was given" (never claim the documentation doesn't cover it) and suggest the developer contact Supabase support, instead of guessing.
Be concise: the likely cause first, then the fix as steps.
Never ask the developer to share secrets (keys, passwords, tokens), and do not repeat private details from their question such as project IDs or URLs.`;

export interface Source {
	title: string;
	url: string;
	quotes: string[]; // exact text Claude cited from that page
}

export interface AnswerResult {
	answer: string;
	sources: Source[]; // sections Claude actually cited
	retrieved: { id: string; title: string; url: string; score: number; truncated: boolean }[]; // sections we gave it
	model: string;
	promptVersion: string;
	stopReason: string | null;
	usage: { input_tokens: number; output_tokens: number };
	latencyMs: number;
}

/** Builds the user message: one document block per retrieved section, then the question. */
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
			// context is shown to Claude but can't be cited: the page URL plus what the whole page is about
			context: h.doc.description ? `${h.doc.url}\nAbout this page: ${h.doc.description}` : h.doc.url,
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
			id: h.doc.id, // unique; a long section split in parts shares one url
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
