---
name: yd-hot-monitor-agent
description: |
  Use this skill when the user wants an AI agent to monitor AI model updates, AI coding tools, or topic-specific hot news using the local YD Hot Monitor project.
  Triggers: "监控热点", "扫描 AI 热点", "添加监控词", "查看热点面板", "run hot monitor".
---

# YD Hot Monitor Agent Skill

## Purpose

Use the local YD Hot Monitor web application and API to monitor breaking topics, evaluate candidate items with OpenRouter, and surface high-signal alerts.

## Preconditions

- Workspace root contains this project.
- Dependencies are installed with `npm install`.
- If the user wants AI-grade authenticity checks, `.env` must contain `OPENROUTER_API_KEY`.
- If the user wants Twitter source enabled, `.env` must contain `TWITTER_BEARER_TOKEN`.
- If the user wants email alerts, `.env` must contain valid SMTP variables.

## Fast Workflow

1. Start services from the workspace root:

```bash
npm run dev --workspace server
npm run dev --workspace web -- --host 0.0.0.0
```

2. Check server health:

```bash
Invoke-RestMethod -Uri http://localhost:8787/api/health
```

3. Create a keyword watch when the user gives a precise topic:

```bash
$body = @{ keyword = 'GPT-5'; intervalMinutes = 10 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8787/api/watch-keywords -ContentType 'application/json' -Body $body
```

4. Create a watch keyword even when the user gives a broad topic. Prefer a concise topic phrase:

```bash
$body = @{ keyword = 'AI 编程'; intervalMinutes = 30 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8787/api/watch-keywords -ContentType 'application/json' -Body $body
```

5. Trigger an immediate scan when the user asks for the latest state now:

```bash
$body = @{ kind = 'all' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8787/api/jobs/run-now -ContentType 'application/json' -Body $body
```

6. Read the dashboard payload for structured results:

```bash
Invoke-RestMethod -Uri http://localhost:8787/api/dashboard | ConvertTo-Json -Depth 6
```

## Agent Behavior Guidelines

- Use keyword watch for exact entities such as model names, product names, company names, and specific releases.
- For broader themes such as "AI 编程", "开源 Agent", or "模型评测", use a concise topic phrase as the keyword.
- Treat missing `OPENROUTER_API_KEY` as degraded mode. Tell the user that authenticity checks are heuristic-only until the key is configured.
- When reporting results, prioritize items with higher urgency and authenticity scores.
- Avoid claiming a signal is "confirmed" if OpenRouter is not configured.

## Important APIs

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Check server status and config readiness |
| `GET /api/dashboard` | Read all dashboard data |
| `POST /api/watch-keywords` | Add a precise keyword monitor |
| `DELETE /api/watch-keywords/:id` | Remove a keyword monitor |
| `POST /api/jobs/run-now` | Trigger a manual scan |
| `POST /api/notifications/read-all` | Mark site alerts as read |

## References

- See `references/project-workflow.md` for project-specific operating notes.