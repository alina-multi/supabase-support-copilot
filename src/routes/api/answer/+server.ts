// POST /api/answer  { "question": "..." }  ->  answer + cited sources (JSON)
import Anthropic from '@anthropic-ai/sdk';
import { error, json } from '@sveltejs/kit';
import { ANTHROPIC_API_KEY } from '$app/env/private'; // read from .env on the server only
import { ask } from '#lib/server/bot.ts';
import type { RequestHandler } from './$types';

const MAX_QUESTION_CHARS = 4000;

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json().catch(() => null);
	const question = typeof body?.question === 'string' ? body.question.trim() : '';
	if (!question) error(400, 'Send JSON like {"question": "..."}');
	if (question.length > MAX_QUESTION_CHARS) error(413, 'Question is too long');
	try {
		const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
		return json(await ask(question, { client }));
	} catch (e) {
		// Missing or wrong API key: say so plainly instead of a generic 500.
		if (e instanceof Anthropic.AuthenticationError || (e instanceof Error && e.name === 'CredentialsError')) {
			error(503, 'No valid Anthropic API key: set ANTHROPIC_API_KEY in .env');
		}
		throw e;
	}
};
