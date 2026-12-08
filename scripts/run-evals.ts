// Runs the bot on every eval case and saves the raw answers for a human to read.
// Usage: npm run evals -- [path/to/eval-set.jsonl]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { ask } from '../src/lib/server/bot';
import { PROMPT_VERSION } from '../src/lib/server/answer';

const file = process.argv[2] ?? 'evals/eval-set-v0.jsonl';
const cases = readFileSync(file, 'utf8')
	.split('\n')
	.filter((l) => l.trim())
	.map((l) => JSON.parse(l));

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const commit = (() => {
	try {
		return execSync('git rev-parse --short HEAD').toString().trim();
	} catch {
		return 'no-git';
	}
})();
mkdirSync('runs', { recursive: true });
const base = `runs/${stamp}-${PROMPT_VERSION}`;

const rows = [];
for (const c of cases) {
	const id = c.metadata?.id ?? '?';
	process.stdout.write(`${id} ... `);
	try {
		const r = await ask(c.vars.question);
		rows.push({ id, type: c.metadata?.type, question: c.vars.question, ...r });
		console.log(`ok (${r.latencyMs} ms, ${r.usage.input_tokens} in / ${r.usage.output_tokens} out)`);
	} catch (e) {
		rows.push({ id, question: c.vars.question, error: String(e) });
		console.log(`ERROR ${e}`);
	}
}

writeFileSync(`${base}.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

// Markdown copy for reading: question, retrieved pages, answer, sources. No grading here.
const md = [`# Baseline run ${stamp}`, `Prompt ${PROMPT_VERSION}, code ${commit}, ${rows.length} cases.`, ''];
for (const r of rows as any[]) {
	md.push(`## ${r.id} (${r.type ?? ''})`, '', `**Question:** ${r.question}`, '');
	if (r.error) {
		md.push(`**ERROR:** ${r.error}`, '');
		continue;
	}
	md.push('**Pages search found:**', ...r.retrieved.map((p: any) => `- ${p.title} (${p.score}) ${p.url}`), '');
	md.push('**Answer:**', '', r.answer, '');
	md.push('**Cited:**', ...(r.sources.length ? r.sources.map((s: any) => `- ${s.title}: ${s.url}`) : ['- (none)']), '');
	md.push(`_${r.model}, stop ${r.stopReason}, ${r.latencyMs} ms, ${r.usage.input_tokens} in / ${r.usage.output_tokens} out_`, '');
	md.push('**My note (first thing that went wrong):** ', '', '---', '');
}
writeFileSync(`${base}.md`, md.join('\n'));
console.log(`\nSaved ${base}.jsonl and ${base}.md`);
