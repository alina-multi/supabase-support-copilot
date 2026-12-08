// Declares the environment variables the app needs. SvelteKit checks them when the app starts.
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	ANTHROPIC_API_KEY: {
		description: 'Anthropic API key, server only (never sent to the browser)',
		schema: (value) => value || undefined // optional, so tests and pages work without it; the API route reports a missing key
	}
});
