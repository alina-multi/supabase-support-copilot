// POST /api/answer  { "question": "..." }  ->  answer + cited sources (JSON)
import { error, json } from '@sveltejs/kit';
import { ask } from '#lib/server/bot.ts';
import type { RequestHandler } from './$types';

const MAX_QUESTION_CHARS = 4000;

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json().catch(() => null);
	const question = typeof body?.question === 'string' ? body.question.trim() : '';
	if (!question) error(400, 'Send JSON like {"question": "..."}');
	if (question.length > MAX_QUESTION_CHARS) error(413, 'Question is too long');
	return json(await ask(question));
};
