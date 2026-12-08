import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFrontmatter, cleanMdx, toDoc, loadDocs } from './docs';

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
