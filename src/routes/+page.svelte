<script lang="ts">
	import type { AnswerResult } from '#lib/server/answer.ts';

	// $state = reactive variables: the page re-renders when they change.
	let question = $state('');
	let loading = $state(false);
	let result = $state<AnswerResult | null>(null);
	let errorText = $state('');

	async function ask(event: SubmitEvent) {
		event.preventDefault();
		loading = true;
		result = null;
		errorText = '';
		try {
			const res = await fetch('/api/answer', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ question })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
			result = await res.json();
		} catch (e) {
			errorText = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}
</script>

<main>
	<h1>Supabase support copilot</h1>
	<p class="hint">Baseline: keyword search over the docs, then one Claude answer with cited pages.</p>

	<form onsubmit={ask}>
		<textarea bind:value={question} rows="6" placeholder="Paste a developer's question..."></textarea>
		<button disabled={loading || !question.trim()}>{loading ? 'Thinking…' : 'Ask'}</button>
	</form>

	{#if errorText}
		<p class="error">Error: {errorText}</p>
	{/if}

	{#if result}
		<section>
			<h2>Answer</h2>
			<pre class="answer">{result.answer}</pre>

			<h2>Cited pages</h2>
			{#if result.sources.length}
				<ul>
					{#each result.sources as s (s.url)}
						<li><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> ({s.quotes.length} quotes)</li>
					{/each}
				</ul>
			{:else}
				<p class="hint">No pages cited.</p>
			{/if}

			<details>
				<summary>Pages the search found ({result.retrieved.length})</summary>
				<ul>
					{#each result.retrieved as p (p.url)}
						<li><a href={p.url} target="_blank" rel="noreferrer">{p.title}</a> score {p.score}{p.truncated ? ' (cut)' : ''}</li>
					{/each}
				</ul>
			</details>

			<p class="hint">
				{result.model} · prompt {result.promptVersion} · {result.latencyMs} ms ·
				{result.usage.input_tokens} in / {result.usage.output_tokens} out tokens
			</p>
		</section>
	{/if}
</main>

<style>
	main { max-width: 760px; margin: 2rem auto; padding: 0 1rem; font-family: system-ui, sans-serif; line-height: 1.5; }
	textarea { width: 100%; font: inherit; padding: 0.5rem; box-sizing: border-box; }
	button { margin-top: 0.5rem; padding: 0.5rem 1.25rem; font: inherit; cursor: pointer; }
	.answer { white-space: pre-wrap; font-family: inherit; background: #f6f6f6; padding: 1rem; border-radius: 6px; }
	.hint { color: #666; font-size: 0.9rem; }
	.error { color: #b00020; }
</style>
