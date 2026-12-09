# Supabase support copilot

An AI assistant that drafts answers to developer support questions from the Supabase documentation, with links to the exact pages it used. A support agent reviews every draft before it is sent.

**Status: baseline (week 2).** The simplest version that works end to end, built first so its real mistakes can be measured before anything gets more complex.

## How the baseline works

```
question -> keyword search over Supabase docs sections (top 8 + neighbours) -> Claude answers using only those sections -> answer + cited sections
```

- **Docs:** the Markdown guides from the public [supabase/supabase](https://github.com/supabase/supabase) repo, pinned to one commit so every run sees the same docs.
- **Search:** in-memory keyword search ([MiniSearch](https://github.com/lucaong/minisearch)) over page sections (pages cut at `##`/`###` headings, each section starts with its heading path). The top 8 sections are sent together with the section before and after each one on the same page (at most 16). No embeddings or database yet, on purpose.
- **Answer:** one call to the Claude API (`claude-sonnet-5-5`) with the sections sent as documents and [citations](https://platform.claude.com/docs/en/build-with-claude/citations) turned on, so every claim points to exact text in a page.
- **Every run records** the model, prompt version, retrieved pages, tokens and latency.

## Run it

Requires Node 20.6+.

```bash
npm install
npm run docs:fetch            # downloads the Supabase docs into data/ (not committed)
cp .env.example .env          # then put your Anthropic API key in .env
npm test                      # unit + route tests, no API key needed (Claude is mocked)
npm run evals                 # answers every case in evals/eval-set-v0.jsonl, saves runs/<date>.md
npm run dev                   # POST /api/answer {"question": "..."}
```

`.env` is git-ignored. Never commit keys.

## Layout

| Path | What |
|---|---|
| `src/lib/server/docs.ts` | Load `.mdx` guides, strip MDX components, build page URLs |
| `src/lib/server/search.ts` | Keyword index and top-k search |
| `src/lib/server/answer.ts` | Prompt, Claude call, citation extraction |
| `src/lib/server/bot.ts` | Search then answer |
| `src/routes/api/answer/+server.ts` | HTTP endpoint |
| `scripts/run-evals.ts` | Run the eval set and save raw answers for review |
| `evals/eval-set-v0.jsonl` | 10 real questions from Supabase GitHub Discussions with pass/fail criteria |

## Data and licences

- Supabase documentation is part of the [supabase/supabase](https://github.com/supabase/supabase) repository, licensed under [Apache 2.0](https://github.com/supabase/supabase/blob/master/LICENSE). It is downloaded at run time and not redistributed here.
- Eval questions are condensed from public [Supabase GitHub Discussions](https://github.com/orgs/supabase/discussions), each linked to its source thread, with personal details removed.
- This is an independent demo project, not affiliated with or endorsed by Supabase.
