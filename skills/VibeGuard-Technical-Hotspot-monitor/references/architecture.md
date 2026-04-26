# Architecture

## Runtime Shape

This Skill runs as a local bundle of scripts plus JSON state.

- No local server process.
- No SQLite dependency.
- No OpenRouter dependency.
- External fetches go directly to search and news sources.
- The chat model performs final hotspot analysis.

## Execution Phases

1. `bootstrap.mjs` ensures local state files exist.
2. `watch-manager.mjs` manages watch targets.
3. `run-scan.mjs` fetches, normalizes, dedupes, and ranks candidates.
4. The agent analyzes staged candidates in chat.
5. `commit-analysis.mjs` writes final analyzed results into local state.
6. `summarize-results.mjs` surfaces recent hotspots.

## Storage

- `watches.json` stores user intent.
- `runs.json` stores raw scan sessions and staged candidates.
- `results.json` stores finalized analyzed hotspots.
- `cache/` holds temporary payloads and optional fetch cache.

## Relationship To The Existing Project

This Skill borrows strategy from the existing hotspot monitor project, but it does not depend on the project's backend runtime.
