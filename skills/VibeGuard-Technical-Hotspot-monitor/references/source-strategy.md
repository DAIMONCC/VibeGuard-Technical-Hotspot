# Source Strategy

## Default Sources

These sources should work without any API key:

- Google News RSS for fresh media coverage.
- Bing News RSS for additional publication spread.
- DuckDuckGo Instant Answer API for general topic discovery.
- Hacker News Algolia search for developer-community signals.

## Optional Source

- TwitterAPI.io for fast-moving social signals.

If Twitter is not configured, treat it as a silent capability downgrade rather than a failure.

## Fetching Principles

- Prefer lightweight endpoints over browser automation.
- Prefer feeds and structured APIs over brittle HTML scraping.
- Keep candidate fields normalized across all sources.
- Do not fetch an excessive number of candidates before ranking.

## Signal Quality Rules

- News and official-looking sources get higher base priority.
- Very old items should be deprioritized.
- Weak overlap with the query should not survive into the final summary.
- Social posts without corroboration should be described carefully.
