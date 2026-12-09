// Turns Supabase .mdx guide files into plain "doc" objects the search and the model can use.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export interface Doc {
	id: string; // stable key, e.g. "auth/social-sign-in/auth-github"
	url: string; // public page we cite, e.g. https://supabase.com/docs/guides/auth/...
	title: string;
	content: string; // cleaned text we search and send to Claude
	description?: string; // one line about the whole page (frontmatter, else its first paragraph)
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
	const content = cleanMdx(body);
	return {
		id,
		url: DOCS_BASE_URL + id,
		title: data.title || id,
		content,
		description: data.description || firstParagraph(content)
	};
}

export const MAX_DESCRIPTION_CHARS = 300;

/** First plain paragraph of a page (not a heading, list, table or code), cut to a short line. */
export function firstParagraph(content: string): string {
	const para = content
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.find((p) => p && !/^(#|```|[-*|>]|\d+\.)/.test(p));
	if (!para) return '';
	const line = para.replace(/\s+/g, ' ');
	return line.length > MAX_DESCRIPTION_CHARS ? `${line.slice(0, MAX_DESCRIPTION_CHARS).trimEnd()}...` : line;
}

// ---------- Chunking: one page -> several sections ----------
// Why: searching and sending whole pages lets long pages win on word count and costs
// ~60k input tokens per question. A section is small and about one thing.

export const MIN_CHUNK_CHARS = 200; // smaller sections are merged into the previous one
export const MAX_CHUNK_CHARS = 6000; // larger sections are split at blank lines (~1.5k tokens)

/** Heading text -> URL anchor, GitHub-style (a guess for headings without an explicit id). */
export function slugify(heading: string): string {
	return heading
		.toLowerCase()
		.replace(/`/g, '')
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.trim()
		.replace(/\s+/g, '-');
}

/** "## Title [#my-id]" -> { text: "Title", slug: "my-id" }; "## Title" -> slug from the text. */
export function parseHeading(line: string): { text: string; slug: string } {
	const raw = line.replace(/^#{2,3}\s+/, '').trim();
	const explicit = raw.match(/^(.*?)\s*\[#([\w-]+)\]\s*$/);
	if (explicit) return { text: explicit[1].trim(), slug: explicit[2] };
	return { text: raw, slug: slugify(raw) };
}

/** Splits text that is too long at blank lines, keeping each part under `max` chars. */
export function splitLong(text: string, max = MAX_CHUNK_CHARS): string[] {
	if (text.length <= max) return [text];
	const parts: string[] = [];
	let current = '';
	for (const para of text.split(/\n\n+/)) {
		if (current && current.length + para.length + 2 > max) {
			parts.push(current);
			current = '';
		}
		current = current ? `${current}\n\n${para}` : para;
	}
	if (current) parts.push(current);
	return parts;
}

/**
 * One page -> sections cut at "## " and "### " headings that are not inside code blocks.
 * Every section starts with its heading path ("Page > Section > Subsection"), and keeps the
 * page's one-line description. Why: a section alone can lose who it belongs to, e.g. a command
 * from a page about an *experimental* feature looked like the normal way to do it.
 * The path is part of the text we search and send. The description is sent to Claude next to
 * the section (see answer.ts) but not searched: in the free retrieval check, searching it too
 * pushed the right sections out of the top 8 (12/24 pages found vs 13/24 without it).
 */
export function chunkDoc(doc: Doc): Doc[] {
	type Heading = { text: string; slug: string };
	type Section = { heading: Heading | null; path: string[]; lines: string[] };
	const sections: Section[] = [{ heading: null, path: [], lines: [] }]; // intro, before any heading
	let h2: string | null = null; // the ## heading we are under, so a ### knows its parent
	let inCode = false;
	for (const line of doc.content.split('\n')) {
		if (/^\s*```/.test(line)) inCode = !inCode;
		const level = inCode ? null : line.match(/^(#{2,3})\s/)?.[1].length;
		if (level) {
			const heading = parseHeading(line);
			if (level === 2) h2 = heading.text;
			const path = level === 3 && h2 ? [h2, heading.text] : [heading.text];
			sections.push({ heading, path, lines: [] });
		} else sections[sections.length - 1].lines.push(line);
	}

	// Merge tiny sections into the one before, so a heading with one short line is not its own chunk.
	const merged: { heading: Heading | null; path: string[]; text: string }[] = [];
	for (const s of sections) {
		const body = s.lines.join('\n').trim();
		const labeled = s.heading ? `${s.heading.text}\n\n${body}`.trim() : body; // as it reads inside another section
		const prev = merged[merged.length - 1];
		if (prev && labeled.length < MIN_CHUNK_CHARS) prev.text = `${prev.text}\n\n${labeled}`;
		else if (body) merged.push({ heading: s.heading, path: s.path, text: body });
		else if (s.heading) merged.push({ heading: s.heading, path: s.path, text: '' }); // heading with only subsections
	}

	return merged
		.filter((m) => m.text)
		.flatMap((m) => {
			const anchor = m.heading ? `#${m.heading.slug}` : '';
			const title = [doc.title, ...m.path].join(' > ');
			return splitLong(m.text).map((part, i) => ({
				id: `${doc.id}${anchor}${i ? `~${i + 1}` : ''}`, // stays unique when a section is split
				url: `${doc.url}${anchor}`,
				title,
				content: `${title}\n\n${part}`,
				description: doc.description
			}));
		});
}

/** Every guide page, cut into sections. This is what the bot searches. */
export function loadChunks(root: string): Doc[] {
	return loadDocs(root).flatMap(chunkDoc);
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
