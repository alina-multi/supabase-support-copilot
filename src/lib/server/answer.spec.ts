import { describe, it, expect, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { buildContent, extractAnswer, answerQuestion, MAX_DOC_CHARS, MODEL, PROMPT_VERSION } from './answer';
import type { SearchHit } from './search';

const hits: SearchHit[] = [
	{ score: 9.5, doc: { id: 'a', title: 'Page A', url: 'https://x/a', content: 'Alpha text' } },
	{ score: 4.2, doc: { id: 'b', title: 'Page B', url: 'https://x/b', content: 'B'.repeat(MAX_DOC_CHARS + 10) } }
];

const cite = (document_index: number, cited_text: string) => ({
	type: 'char_location' as const, document_index, cited_text,
	document_title: null, start_char_index: 0, end_char_index: 1, file_id: null
});

// A fake Claude reply in the shape the API returns when citations are on.
const fakeMessage = {
	model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 },
	content: [
		{ type: 'text', text: 'The cause is X. ', citations: [cite(0, 'Alpha text')] },
		{ type: 'text', text: 'Fix: do Y.', citations: [cite(0, 'more alpha'), cite(7, 'bad index')] }
	]
};

describe('buildContent', () => {
	it('sends one cited document per page, then the question', () => {
		const content = buildContent('Why?', hits);
		expect(content).toHaveLength(3);
		expect(content[0]).toMatchObject({ type: 'document', title: 'Page A', citations: { enabled: true } });
		expect(content[2]).toMatchObject({ type: 'text' });
	});
	it('tells Claude what the whole page is about, next to each section', () => {
		const withAbout = [{ ...hits[0], doc: { ...hits[0].doc, description: 'Experimental commands.' } }];
		const doc = buildContent('Why?', withAbout)[0] as { context: string };
		expect(doc.context).toBe(`${hits[0].doc.url}\nAbout this page: Experimental commands.`);
	});
	it('caps very long pages', () => {
		const doc = buildContent('Why?', hits)[1] as { source: { data: string } };
		expect(doc.source.data.length).toBe(MAX_DOC_CHARS);
	});
});

describe('extractAnswer', () => {
	it('joins text and groups citations by page, ignoring bad indexes', () => {
		const { answer, sources } = extractAnswer(fakeMessage as never, hits);
		expect(answer).toBe('The cause is X. Fix: do Y.');
		expect(sources).toEqual([{ title: 'Page A', url: 'https://x/a', quotes: ['Alpha text', 'more alpha'] }]);
	});
	it('returns no sources when Claude cites nothing', () => {
		const { sources } = extractAnswer({ content: [{ type: 'text', text: 'Not in docs.', citations: null }] } as never, hits);
		expect(sources).toEqual([]);
	});
});

describe('answerQuestion (Claude mocked)', () => {
	it('calls the API once and returns answer, sources and run metadata', async () => {
		const create = vi.fn().mockResolvedValue(fakeMessage);
		const client = { beta: { messages: { create } } } as unknown as Anthropic;
		const r = await answerQuestion('Why?', hits, client);
		expect(create).toHaveBeenCalledOnce();
		expect(create.mock.calls[0][0]).toMatchObject({ model: MODEL, fallbacks: 'default' });
		expect(r.sources[0].url).toBe('https://x/a');
		expect(r.retrieved[1].truncated).toBe(true);
		expect(r.promptVersion).toBe(PROMPT_VERSION);
	});
});
