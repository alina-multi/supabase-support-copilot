// Regression test: a long docs section is split into parts that share one URL.
// The "Pages the search found" list used the URL as its key, so two parts crashed the page.
// fetch is mocked: no server, no Claude call, $0.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import Page from './+page.svelte';

const url = 'https://supabase.com/docs/guides/auth/auth-mfa#enforce-rules-for-mfa-logins';
const fakeAnswer = {
	answer: 'Fake answer for the test',
	sources: [{ url, title: 'MFA', quotes: [] }],
	retrieved: [
		{ id: 'auth/auth-mfa#enforce-rules-for-mfa-logins', title: 'MFA part 1', url, score: 1, truncated: false },
		{ id: 'auth/auth-mfa#enforce-rules-for-mfa-logins~2', title: 'MFA part 2', url, score: 0, truncated: false }
	],
	model: 'fake-model',
	promptVersion: 'test',
	latencyMs: 0,
	usage: { input_tokens: 0, output_tokens: 0 }
};

afterEach(() => vi.unstubAllGlobals());

describe('answer page', () => {
	it('shows two parts of the same docs section without crashing', async () => {
		const fetchMock = vi.fn(async () => Response.json(fakeAnswer));
		vi.stubGlobal('fetch', fetchMock);
		render(Page);

		await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'How do I enforce MFA?' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

		expect(await screen.findByText('Fake answer for the test')).toBeInTheDocument();
		expect(screen.getByText(/MFA part 1/)).toBeInTheDocument();
		expect(screen.getByText(/MFA part 2/)).toBeInTheDocument();
		expect(fetchMock).toHaveBeenCalledWith('/api/answer', expect.objectContaining({ method: 'POST' }));
	});
});
