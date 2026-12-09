import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFrontmatter, cleanMdx, toDoc, loadDocs, chunkDoc, slugify, parseHeading, splitLong, firstParagraph, MAX_CHUNK_CHARS, MAX_DESCRIPTION_CHARS } from './docs';

describe('parseFrontmatter', () => {
	it('reads quoted values and returns the body', () => {
		const { data, body } = parseFrontmatter("---\nid: 'auth-github'\ntitle: 'Sign in with GitHub'\n---\n\nHello");
		expect(data.title).toBe('Sign in with GitHub');
		expect(body.trim()).toBe('Hello');
	});
	it('handles files without frontmatter', () => {
		expect(parseFrontmatter('Just text').data).toEqual({});
	});
});

describe('cleanMdx', () => {
	it('drops component tags and imports but keeps prose', () => {
		const out = cleanMdx("import X from 'y'\n\nText\n<Tabs\n  scrollable\n>\n<TabPanel id=\"js\" label=\"JS\">\nMore\n</TabPanel>");
		expect(out).toBe('Text\nMore');
	});
	it('keeps code blocks untouched, even lines that look like tags', () => {
		const code = '```tsx\n<App />\nimport x from "y"\n```';
		expect(cleanMdx(code)).toBe(code);
	});
});

describe('toDoc / loadDocs', () => {
	it('builds the public URL from the file path', () => {
		const d = toDoc('auth/social-sign-in/auth-github.mdx', "---\ntitle: 'GitHub'\n---\nBody");
		expect(d.url).toBe('https://supabase.com/docs/guides/auth/social-sign-in/auth-github');
		expect(d.title).toBe('GitHub');
	});
	it('skips partial files that start with _', () => {
		const root = mkdtempSync(join(tmpdir(), 'docs-'));
		mkdirSync(join(root, 'auth'));
		writeFileSync(join(root, 'auth', 'page.mdx'), "---\ntitle: 'Page'\n---\nReal content");
		writeFileSync(join(root, 'auth', '_template.mdx'), 'Template');
		const docs = loadDocs(root);
		expect(docs.map((d) => d.id)).toEqual(['auth/page']);
	});
});

describe('chunking', () => {
	const page = (content: string) => ({ id: 'auth/github', url: 'https://x/auth/github', title: 'GitHub', content });
	const long = (word: string) => `${word} `.repeat(60).trim(); // > 200 chars, so not merged

	it('cuts a page at ## and ### headings and links each part to its section', () => {
		const chunks = chunkDoc(page(`${long('intro')}\n\n## Find your callback URL\n\n${long('callback')}\n\n### Step two\n\n${long('step')}`));
		expect(chunks.map((c) => c.title)).toEqual([
			'GitHub',
			'GitHub > Find your callback URL',
			'GitHub > Find your callback URL > Step two' // a ### keeps its parent ## in the path
		]);
		expect(chunks[1].url).toBe('https://x/auth/github#find-your-callback-url');
		expect(chunks[1].id).toBe('auth/github#find-your-callback-url');
		expect(chunks[2].content.startsWith('GitHub > Find your callback URL > Step two\n\n')).toBe(true);
	});

	it('starts a ### under a new ## with the new parent', () => {
		const chunks = chunkDoc(page(`## One\n\n${long('first')}\n\n## Two\n\n${long('second')}\n\n### Deep\n\n${long('third')}`));
		expect(chunks.at(-1)!.title).toBe('GitHub > Two > Deep');
	});

	it('keeps the page description on every section', () => {
		const chunks = chunkDoc({ ...page(`${long('intro')}\n\n## Setup\n\n${long('setup')}`), description: 'Experimental commands.' });
		expect(chunks.every((c) => c.description === 'Experimental commands.')).toBe(true);
	});

	it('does not take a # line inside a code block as a parent heading', () => {
		const chunks = chunkDoc(page(`## Real\n\n${long('first')}\n\n\`\`\`bash\n## fake\n\`\`\`\n\n### Child\n\n${long('second')}`));
		expect(chunks.map((c) => c.title)).toEqual(['GitHub > Real', 'GitHub > Real > Child']);
	});

	it('does not cut at # lines inside code blocks', () => {
		const chunks = chunkDoc(page(`${long('intro')}\n\n\`\`\`bash\n## not a heading\necho hi\n\`\`\``));
		expect(chunks).toHaveLength(1);
		expect(chunks[0].content).toContain('## not a heading');
	});

	it('merges a tiny section into the one before it', () => {
		const chunks = chunkDoc(page(`${long('intro')}\n\n## Resources\n\nOne link.`));
		expect(chunks).toHaveLength(1);
		expect(chunks[0].content).toContain('Resources\n\nOne link.');
	});

	it('splits a very long section at blank lines, keeping ids unique', () => {
		const para = 'x'.repeat(2500);
		const chunks = chunkDoc(page(`## Big\n\n${[para, para, para].join('\n\n')}`));
		expect(chunks.length).toBeGreaterThan(1);
		expect(chunks.every((c) => c.content.length <= MAX_CHUNK_CHARS)).toBe(true);
		expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
		expect(chunks.every((c) => c.url === 'https://x/auth/github#big')).toBe(true);
	});

	it('builds anchors like the docs site and honours explicit [#id] anchors', () => {
		expect(slugify('Use `supabase.auth` (v2)!')).toBe('use-supabaseauth-v2');
		expect(parseHeading('## Read project data [#metrics-api]')).toEqual({ text: 'Read project data', slug: 'metrics-api' });
	});

	it('leaves short text whole', () => {
		expect(splitLong('short')).toEqual(['short']);
	});
});

describe('page description', () => {
	it('comes from frontmatter when there is one', () => {
		const d = toDoc('a/b.mdx', "---\ntitle: 'B'\ndescription: 'About B.'\n---\n\nFirst paragraph.");
		expect(d.description).toBe('About B.');
	});

	it('falls back to the first plain paragraph, skipping headings and code', () => {
		expect(firstParagraph('## Heading\n\n```bash\nls\n```\n\nThe real   intro\ntext.\n\nMore.')).toBe('The real intro text.');
	});

	it('is cut short', () => {
		expect(firstParagraph('x'.repeat(1000)).length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS + 3);
	});
});
