import { describe, it, expect, vi } from 'vitest';

// Replace the real bot (docs + Claude) with a stub: this test checks only the HTTP layer.
vi.mock('#lib/server/bot.ts', () => ({
	ask: vi.fn(async (q: string) => ({ answer: `echo: ${q}`, sources: [] }))
}));
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: 'test-key' }));
const { POST } = await import('./+server');

const call = (body: unknown) =>
	POST({ request: new Request('http://x/api/answer', { method: 'POST', body: JSON.stringify(body) }) } as never);

describe('POST /api/answer', () => {
	it('returns the bot answer as JSON', async () => {
		const res = await call({ question: '  Why 403?  ' });
		expect(await res.json()).toEqual({ answer: 'echo: Why 403?', sources: [] });
	});
	it('rejects a missing question with 400', async () => {
		await expect(call({})).rejects.toMatchObject({ status: 400 });
	});
	it('rejects a huge question with 413', async () => {
		await expect(call({ question: 'a'.repeat(5000) })).rejects.toMatchObject({ status: 413 });
	});
});

describe('POST /api/answer without an API key', () => {
	it('answers 503 with a clear message', async () => {
		const { ask } = await import('#lib/server/bot.ts');
		const err = Object.assign(new Error('no key'), { name: 'CredentialsError' });
		vi.mocked(ask).mockRejectedValueOnce(err);
		await expect(call({ question: 'hi' })).rejects.toMatchObject({ status: 503 });
	});
});
