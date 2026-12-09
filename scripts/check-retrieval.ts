// Free check of the search step only (no Claude call, no API key). For every case:
//  - page:    is a page that holds the answer among the sections we would send? (rank of the first one)
//  - section: is the exact sentence the answer needs inside the text we would send?
// Targets (pages + a regex for that sentence) come from evals/retrieval-targets-v0.json,
// filled by hand from the error analysis. A page hit with no section hit means we found the
// right page but cut out the wrong part of it.
// Usage: npx tsx scripts/check-retrieval.ts [--quiet] [--topk=8] [--neighbors=on|off] [--maxchunks=N] [--maxtokens=N] [cases.jsonl ...]
import { readFileSync } from 'node:fs';
import { getIndex, RETRIEVAL, DEFAULT_DOCS_DIR } from '../src/lib/server/bot';
import { retrieve } from '../src/lib/server/search';
import { MAX_DOC_CHARS } from '../src/lib/server/answer';

const args = process.argv.slice(2);
const quiet = args.includes('--quiet');
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const files = args.filter((a) => !a.startsWith('--'));
// Retrieval settings to compare; defaults are the bot's own (RETRIEVAL in bot.ts).
const opts = {
	...RETRIEVAL,
	...(flag('topk') && { topK: Number(flag('topk')) }),
	...(flag('neighbors') && { neighbors: flag('neighbors') === 'on' }),
	...(flag('maxchunks') && { maxChunks: Number(flag('maxchunks')) }),
	...(flag('maxtokens') && { maxChars: Number(flag('maxtokens')) * 4 })
};
const caseFiles = files.length ? files : ['evals/eval-set-v0.jsonl', 'evals/discussions-batch-1.jsonl'];
const cases = caseFiles.flatMap((f) =>
	readFileSync(f, 'utf8')
		.split('\n')
		.filter((l) => l.trim())
		.map((l) => JSON.parse(l))
);
const targets: Record<string, { pages: string[]; fact: string | null }> = JSON.parse(
	readFileSync('evals/retrieval-targets-v0.json', 'utf8')
);

// Page path without site and anchor: "functions/auth", "auth/social-sign-in/auth-github".
const pageKey = (url: string) => url.split('#')[0].replace(/\/$/, '').replace(/^.*\/docs\/guides\//, '');

const { docs, index } = getIndex(process.env.DOCS_DIR ?? DEFAULT_DOCS_DIR);
let pageCases = 0, pageFound = 0, factCases = 0, factFound = 0, totalChars = 0;
const rows: string[] = [];
for (const c of cases) {
	const id: string = c.metadata?.id ?? '?';
	const t = targets[id] ?? { pages: [], fact: null };
	const hits = retrieve(index, docs, c.vars.question, opts);
	const sent = hits.map((h) => h.doc.content.slice(0, MAX_DOC_CHARS));
	totalChars += sent.reduce((n, s) => n + s.length, 0);

	const rank = hits.findIndex((h) => t.pages.includes(pageKey(h.doc.url)));
	const page = !t.pages.length ? '-' : rank >= 0 ? `#${rank + 1}` : 'missed';
	if (t.pages.length) pageCases++;
	if (rank >= 0) pageFound++;

	let section = '-';
	if (t.fact) {
		factCases++;
		const re = new RegExp(t.fact);
		const at = sent.findIndex((s) => re.test(s));
		section = at >= 0 ? `yes (#${at + 1})` : 'no';
		if (at >= 0) factFound++;
	}
	rows.push(`${id.padEnd(7)} page: ${page.padEnd(7)} section: ${section.padEnd(9)} ~${Math.round(sent.join('').length / 4)} tokens`);
	if (!quiet) for (const h of hits) rows.push(`    ${Math.round(h.score)}  ${h.doc.id}`);
}
console.log(rows.join('\n'));
console.log(`\nSettings: ${JSON.stringify(opts)}`);
console.log(`Page with the answer in what we send: ${pageFound}/${pageCases} cases`);
console.log(`Exact sentence the answer needs was sent: ${factFound}/${factCases} cases`);
console.log(`Docs sent per question: ~${Math.round(totalChars / cases.length / 4)} tokens on average (chars / 4)`);
