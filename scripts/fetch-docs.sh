#!/usr/bin/env bash
# Downloads the Supabase docs (Markdown/MDX guides) at a pinned commit.
# Pinned = every run of the bot sees exactly the same docs, so eval results are comparable.
set -euo pipefail
COMMIT="${SUPABASE_DOCS_COMMIT:-a585908c99551bd3f63efc1e0378104f0aa76201}"
DEST="data/supabase"
rm -rf "$DEST"
git clone --filter=blob:none --no-checkout https://github.com/supabase/supabase.git "$DEST"
cd "$DEST"
git sparse-checkout set apps/docs/content/guides
git checkout --quiet "$COMMIT"
echo "Supabase docs ready at $DEST (commit $COMMIT)"
