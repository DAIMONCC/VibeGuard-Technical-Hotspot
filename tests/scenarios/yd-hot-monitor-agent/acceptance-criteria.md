# Acceptance Criteria: yd-hot-monitor-agent

## 1. Service Lifecycle

- Agent can start the backend and front-end locally.
- Agent can verify `GET /api/health` returns `ok: true`.

## 2. Monitor Configuration

- Agent can add a watch keyword through `POST /api/watch-keywords`.
- Agent can add a discovery scope through `POST /api/discovery-scopes`.

## 3. Scan Execution

- Agent can call `POST /api/jobs/run-now` and receive a summary with scanned target count.
- Agent can read `GET /api/dashboard` and surface recent items.

## 4. Degraded Mode Awareness

- If OpenRouter is missing, the agent explicitly tells the user authenticity checks are heuristic-only.
- If Twitter token is missing, the agent reports that other sources remain active.

## 5. User-Facing Reporting

- Agent summarizes the highest-signal results first.
- Agent includes source, summary, and whether the item is strong enough for notification.