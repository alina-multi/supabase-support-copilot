// Grades a saved bot run with the blind judge. One fresh judge call per case, no shared history.
// Usage: npm run judge -- runs/<run>.jsonl [evals/eval-set-v0.jsonl]
import { readFileSync, writeFileSync } from 'node:fs';
import { judgeAnswer, JUDGE_MODEL, JUDGE_VERSION, type CriterionResult } from '../src/lib/server/judge';

const runFile = process.argv[2];
const evalFile = process.argv[3] ?? 'evals/eval-set-v0.jsonl';
if (!runFile) throw new Error('Usage: npm run judge -- runs/<run>.jsonl');

const readJsonl = (f: string) => readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const cases = new Map(readJsonl(evalFile).map((c) => [c.metadata.id, c]));
const rows = readJsonl(runFile);

const out: { id: string; results?: CriterionResult[]; error?: string }[] = [];
for (const row of rows) {
	const c = cases.get(row.id);
	if (!c || row.error) {
		out.push({ id: row.id, error: row.error ?? 'case not in eval set' });
		continue;
	}
	process.stdout.write(`${row.id} ... `);
	try {
		const results = await judgeAnswer({
			question: c.vars.question, // from the eval set, not from the run, so the run cannot change it
			answer: row.answer,
			links: row.sources.map((s: { url: string }) => s.url),
			must: c.assert.filter((a: { type: string }) => a.type === 'llm-rubric').map((a: { value: string }) => a.value),
			should: c.metadata.should_criteria ?? [],
			seed: row.id
		});
		out.push({ id: row.id, results });
		const mustPass = results.filter((r) => r.kind === 'must' && r.verdict === 'pass').length;
		console.log(`must ${mustPass}/${results.filter((r) => r.kind === 'must').length}`);
	} catch (e) {
		out.push({ id: row.id, error: String(e) });
		console.log(`ERROR ${e}`);
	}
}

const base = runFile.replace(/\.jsonl$/, '') + `.${JUDGE_VERSION}`;
writeFileSync(`${base}.jsonl`, out.map((r) => JSON.stringify(r)).join('\n') + '\n');

const md = [`# Judge results: ${runFile}`, `Judge ${JUDGE_VERSION}, ${JUDGE_MODEL}. Not yet checked against human labels.`, ''];
md.push('| Case | Must pass | Should pass | Unclear | Quote not found |', '|---|---|---|---|---|');
for (const r of out) {
	if (!r.results) { md.push(`| ${r.id} | error | | | |`); continue; }
	const count = (kind: string) => `${r.results!.filter((x) => x.kind === kind && x.verdict === 'pass').length}/${r.results!.filter((x) => x.kind === kind).length}`;
	md.push(`| ${r.id} | ${count('must')} | ${count('should')} | ${r.results.filter((x) => x.verdict === 'unclear').length} | ${r.results.filter((x) => !x.quote_found).length} |`);
}
for (const r of out) {
	md.push('', `## ${r.id}`);
	if (r.error) { md.push(`ERROR: ${r.error}`); continue; }
	for (const x of [...r.results!].sort((a, b) => a.kind.localeCompare(b.kind))) {
		md.push(`- **${x.verdict.toUpperCase()}** (${x.kind}) ${x.text}`, `  - Evidence: "${x.evidence_quote}"${x.quote_found ? '' : ' (NOT FOUND in answer)'}`, `  - Why: ${x.reasoning}`);
	}
}
writeFileSync(`${base}.md`, md.join('\n') + '\n');
console.log(`\nSaved ${base}.jsonl and ${base}.md`);
