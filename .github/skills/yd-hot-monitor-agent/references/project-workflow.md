# Project Workflow Reference

## What This Project Does

- Aggregates candidate items from multiple sources.
- Uses OpenRouter to judge relevance, authenticity, and whether to notify.
- Stores accepted items in SQLite.
- Exposes a simple local API for the web app and other agents.

## Source Strategy

- DuckDuckGo HTML search for general web discovery without paid search APIs.
- Google News RSS for fresher media and blog coverage.
- Hacker News search for technical community signals.
- Twitter API for fast-moving social updates when a bearer token is configured.

## Practical Operating Notes

- If the dashboard shows `AI 识别 待配置`, add `OPENROUTER_API_KEY` before trusting authenticity judgments.
- If there are too many stale results, narrow the keyword or use a more specific discovery query.
- The scheduler runs every 5 minutes and only scans targets whose interval has elapsed.
- The app stores data in `data/hot-monitor.sqlite`.

## Recommended Prompts For Agents

- "帮我新增一个监控词：Claude Code，10 分钟扫描一次。"
- "帮我创建一个 AI 编程 的热点范围，并马上扫描。"
- "读取热点面板，告诉我最值得写内容的 3 条。"