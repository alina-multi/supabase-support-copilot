// Turns Supabase .mdx guide files into plain "doc" objects the search and the model can use.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export interface Doc {
	id: string; // stable key, e.g. "auth/social-sign-in/auth-github"
	url: string; // public page we cite, e.g. https://supabase.com/docs/guides/auth/...
	title: string;
	content: string; // cleaned text we search and send to Claude
}

const DOCS_BASE_URL = 'https://supabase.com/docs/guides/';

/** Reads `key: 'value'` lines from the --- frontmatter --- block at the top of a file. */
export function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
	const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!match) return { data: {}, body: raw };
	const data: Record<string, string> = {};
	for (const line of match[1].split(/\r?\n/)) {
		const kv = line.match(/^(\w[\w-]*):\s*(.*)$/);
		if (kv) data[kv[1]] = kv[2].trim().replace(/^['"]|['"]$/g, '');
	}
	return { data, body: raw.slice(match[0].length) };
}

/** Removes MDX-only syntax (React components, imports) but keeps prose and code blocks. */
export function cleanMdx(body: string): string {
	const out: string[] = [];
	let inCode = false;
	let inTag = false; // inside a component tag that spans several lines: <Tabs\n  prop\n>
	for (const line of body.split(/\r?\n/)) {
		if (!inTag && /^\s*```/.test(line)) inCode = !inCode;
		if (inCode || /^\s*```/.test(line)) {
			out.push(line);
			continue;
		}
		if (inTag) {
			if (line.includes('>')) inTag = false;
			continue;
		}
		if (/^\s*(import|export)\s/.test(line)) continue; // MDX imports
		if (/^\s*<\/?\$?[A-Z][\w.]*/.test(line)) {
			// a line that starts with a component tag (capital letter = React component, not HTML)
			if (!line.includes('>')) inTag = true;
			continue;
		}
		out.push(line);
	}
	return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** "auth/social-sign-in/auth-github.mdx" -> id + public URL. */
export function pathToId(relPath: string): string {
	return relPath.split(sep).join('/').replace(/\.mdx?$/, '');
}

export function toDoc(relPath: string, raw: string): Doc {
	const { data, body } = parseFrontmatter(raw);
	const id = pathToId(relPath);
	return {
		id,
		url: DOCS_BASE_URL + id,
		title: data.title || id,
		content: cleanMdx(body)
	};
}

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const full = join(dir, name);
		return statSync(full).isDirectory() ? walk(full) : [full];
	});
}

/** Loads every guide page. Files starting with "_" are templates/partials, not real pages. */
export function loadDocs(root: string): Doc[] {
	return walk(root)
		.filter((f) => /\.mdx?$/.test(f) && !f.split(sep).pop()!.startsWith('_'))
		.map((f) => toDoc(relative(root, f), readFileSync(f, 'utf8')))
		.filter((d) => d.content.length > 0);
}
