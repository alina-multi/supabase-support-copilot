import { describe, it, expect, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { buildCriteria, buildJudgeInput, mergeResults, seededShuffle, judgeAnswer, JUDGE_SYSTEM } from './judge';

describe('blind judge input', () => {
	const criteria = buildCriteria(['Gives fix X'], ['Mentions Y'], 'sb-001');

	it('hides must/should and uses neutral ids', () => {
		const text = buildJudgeInput('Q?', 'Answer', [], criteria);
		expect(text).toMatch(/c1: /);
		expect(text).not.toMatch(/must|should/i);
	});
	it('contains nothing but question, answer, links and criteria', () => {
		const text = buildJudgeInput('Q?', 'Answer', ['https://a'], criteria);
		expect(text.match(/<(\w+)>/g)).toEqual(['<question>', '<answer>', '<cited_links>', '<criteria>']);
	});
	it('never names the system that wrote the answer', () => {
		expect(JUDGE_SYSTEM).not.toMatch(/claude|anthropic|bot|model|reference|expected/i);
	});
});

describe('seededShuffle', () => {
	it('is repeatable for the same seed and keeps all items', () => {
		const a = seededShuffle([1, 2, 3, 4, 5], 's');
		expect(seededShuffle([1, 2, 3, 4, 5], 's')).toEqual(a);
		expect([...a].sort()).toEqual([1, 2, 3, 4, 5]);
	});
});

describe('mergeResults', () => {
	const criteria = buildCriteria(['A', 'B'], [], 'x');
	it('flags a quote that is not in the answer', () => {
		const r = mergeResults(criteria, 'The fix is to enable read access.', {
			results: [
				{ criterion_id: 'c1', evidence_quote: 'enable read  ACCESS', reasoning: 'ok', verdict: 'pass' },
				{ criterion_id: 'c2', evidence_quote: 'made up text', reasoning: 'hm', verdict: 'pass' }
			]
		});
		expect(r.map((x) => x.quote_found)).toEqual([true, false]);
	});
	it('marks a criterion the judge skipped as unclear', () => {
		const r = mergeResults(criteria, 'x', { results: [] });
		expect(r.every((x) => x.verdict === 'unclear')).toBe(true);
	});
});

describe('judgeAnswer (API mocked)', () => {
	it('makes one fresh call with only the judge system prompt and one user message', async () => {
		const parse = vi.fn().mockResolvedValue({
			stop_reason: 'end_turn',
			parsed_output: { results: [{ criterion_id: 'c1', evidence_quote: '', reasoning: 'no', verdict: 'fail' }] }
		});
		const client = { messages: { parse } } as unknown as Anthropic;
		const r = await judgeAnswer({ question: 'Q', answer: 'A', links: [], must: ['M'], should: [], seed: 's' }, client);
		const req = parse.mock.calls[0][0];
		expect(req.messages).toHaveLength(1);
		expect(req.system).toBe(JUDGE_SYSTEM);
		expect(r[0]).toMatchObject({ kind: 'must', verdict: 'fail' });
	});
});
