# Acceptance Criteria: VibeGuard-Technical-Hotspot-monitor

## 1. Self-Contained Runtime

- The Skill can initialize its own local state without starting any local server.
- The Skill does not require SQLite.
- The Skill does not require OpenRouter.

## 2. Watch Management

- The Skill can add a watch target locally.
- The Skill can enable, disable, delete, and list watch targets locally.

## 3. Candidate Fetching

- The Skill can fetch candidates from public sources without API keys.
- If `TWITTERAPI_IO_API_KEY` is missing, Twitter is skipped without failing the run.

## 4. Analysis Handoff

- The Skill can stage ranked candidates for chat-model analysis.
- The Skill can persist model-produced analysis back into local JSON files.

## 5. Result Consumption

- The Skill can summarize the most relevant recent hotspots from local state.
- The Skill can explain when a run produced only weak, stale, or indirect signals.
